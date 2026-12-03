
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '1mb' }));
app.use(express.static(__dirname));

// =====================================
// CONFIGURATION
// =====================================

const DATA = path.join(__dirname, 'games.json');

const defaultGames = [
    {
        id: 'boxing',
        title: 'Ring de Boxe',
        icon: '🥊',
        description: 'Affronte un adversaire en ligne.',
        status: 'active',
        builtin: true
    },
    {
        id: 'morpion',
        title: 'Morpion',
        icon: '⭕',
        description: 'Le classique du morpion, en ligne.',
        status: 'active',
        builtin: true
    },
    {
        id: 'chess',
        title: 'Échecs',
        icon: '♟️',
        description: 'Un duel de stratégie sur un échiquier.',
        status: 'active',
        builtin: true
    }
];

function loadGames() {
    try {
        return JSON.parse(fs.readFileSync(DATA, 'utf8'));
    } catch {
        return defaultGames;
    }
}

let games = loadGames();

function saveGames() {
    fs.writeFileSync(DATA, JSON.stringify(games, null, 2));
}

function isOwner(name) {
    return String(name || '').trim().toLowerCase() === 'owner63';
}

// =====================================
// API DES JEUX
// =====================================

app.get('/api/games', (req, res) => {
    res.json(
        games.map(({ id, title, icon, description, status, builtin, code }) => ({
            id,
            title,
            icon,
            description,
            status,
            builtin,
            hasCode: !!code
        }))
    );
});

app.get('/api/game/:id', (req, res) => {
    const game = games.find(g => g.id === req.params.id);

    if (!game) {
        return res.status(404).json({ error: 'Jeu introuvable' });
    }

    res.json({
        id: game.id,
        title: game.title,
        code: game.code || ''
    });
});

// =====================================
// ADMINISTRATION OWNER63
// =====================================

app.get('/api/admin/list', (req, res) => {
    if (!isOwner(req.headers['x-player-name'])) {
        return res.status(403).json({ error: 'Accès refusé' });
    }

    res.json(games);
});

// Ajouter un jeu
app.post('/api/admin/games', (req, res) => {
    if (!isOwner(req.headers['x-player-name'])) {
        return res.status(403).json({ error: 'Accès refusé' });
    }

    const {
        id,
        title,
        icon = '🎮',
        description = '',
        code = ''
    } = req.body || {};

    if (!title || !code) {
        return res.status(400).json({
            error: 'Titre et code obligatoires'
        });
    }

    const cleanId = String(id || 'custom-' + Date.now())
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .slice(0, 40);

    if (games.some(g => g.id === cleanId)) {
        return res.status(409).json({
            error: 'Cet identifiant existe déjà'
        });
    }

    games.push({
        id: cleanId,
        title: String(title).slice(0, 40),
        icon: String(icon).slice(0, 8),
        description: String(description).slice(0, 120),
        status: 'active',
        builtin: false,
        code: String(code).slice(0, 500000)
    });

    saveGames();

    res.json({
        ok: true,
        games
    });
});

// Modifier un jeu ou son code
app.patch('/api/admin/games/:id', (req, res) => {
    if (!isOwner(req.headers['x-player-name'])) {
        return res.status(403).json({ error: 'Accès refusé' });
    }

    const game = games.find(g => g.id === req.params.id);

    if (!game) {
        return res.status(404).json({
            error: 'Jeu introuvable'
        });
    }

    const {
        title,
        icon,
        description,
        status,
        code
    } = req.body || {};

    if (title !== undefined) game.title = String(title).slice(0, 40);
    if (icon !== undefined) game.icon = String(icon).slice(0, 8);
    if (description !== undefined) game.description = String(description).slice(0, 120);

    if (status !== undefined && ['active', 'maintenance'].includes(status)) {
        game.status = status;
    }

    if (code !== undefined) {
        game.code = String(code).slice(0, 500000);
    }

    saveGames();

    res.json({
        ok: true,
        games
    });
});

// Supprimer un jeu
app.delete('/api/admin/games/:id', (req, res) => {
    if (!isOwner(req.headers['x-player-name'])) {
        return res.status(403).json({ error: 'Accès refusé' });
    }

    const game = games.find(g => g.id === req.params.id);

    if (!game) {
        return res.status(404).json({
            error: 'Jeu introuvable'
        });
    }

    games = games.filter(g => g.id !== req.params.id);

    saveGames();

    res.json({
        ok: true,
        games
    });
});

// Vérifier le serveur
app.get('/api/health', (req, res) => {
    res.json({ ok: true });
});

// =====================================
// MULTIJOUEUR
// =====================================

const rooms = new Map();

function generateRoomCode() {
    let code;

    do {
        code = Math.random().toString(36).slice(2, 6).toUpperCase();
    } while (rooms.has(code));

    return code;
}

function roomPayload(room) {
    return {
        game: room.game,
        players: room.players.map(p => p.name),
        firstTurn: room.firstTurn || 0,
        fen: room.fen || null
    };
}

function checkMorpionWin(board) {
    const combinations = [
        [0, 1, 2],
        [3, 4, 5],
        [6, 7, 8],
        [0, 3, 6],
        [1, 4, 7],
        [2, 5, 8],
        [0, 4, 8],
        [2, 4, 6]
    ];

    return combinations.some(([a, b, c]) =>
        board[a] &&
        board[a] === board[b] &&
        board[a] === board[c]
    );
}

// =====================================
// SOCKET.IO
// =====================================

io.on('connection', socket => {

    // Créer un salon
    socket.on('create-room', ({ game, name }) => {

        if (!games.some(g => g.id === game && g.status === 'active')) {
            return socket.emit('room-error', 'Ce jeu est indisponible.');
        }

        const code = generateRoomCode();

        const room = {
            code,
            game,

            players: [
                {
                    id: socket.id,
                    name: String(name || 'Joueur 1').slice(0, 16)
                }
            ],

            board: Array(9).fill(null),
            turn: 0,
            firstTurn: 0,
            scores: [0, 0],
            resetTimer: null,

            fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
        };

        rooms.set(code, room);

        socket.join(code);
        socket.data.room = code;
        socket.data.playerIndex = 0;

        socket.emit('room-created', { code });
    });

    // Rejoindre un salon
    socket.on('join-room', ({ code, name }) => {

        const roomCode = String(code || '').toUpperCase();
        const room = rooms.get(roomCode);

        if (!room) {
            return socket.emit('room-error', 'Code de salon introuvable.');
        }

        if (room.players.length >= 2) {
            return socket.emit('room-error', 'Ce salon est complet.');
        }

        room.players.push({
            id: socket.id,
            name: String(name || 'Joueur 2').slice(0, 16)
        });

        socket.join(room.code);

        socket.data.room = room.code;
        socket.data.playerIndex = 1;

        socket.emit('room-joined', roomPayload(room));

        io.to(room.code)
            .except(socket.id)
            .emit('player-joined', roomPayload(room));
    });

    // =================================
    // MORPION
    // =================================

    socket.on('morpion-move', ({ index }) => {

        const room = rooms.get(socket.data.room);

        if (
            !room ||
            room.game !== 'morpion' ||
            room.resetTimer ||
            !Number.isInteger(index) ||
            index < 0 ||
            index > 8
        ) {
            return;
        }

        const player = socket.data.playerIndex;

        if (player !== room.turn || room.board[index]) {
            return;
        }

        room.board[index] = player === room.firstTurn ? 'X' : 'O';

        if (checkMorpionWin(room.board)) {

            room.scores[player]++;

            io.to(room.code).emit('morpion-result', {
                board: room.board,
                scores: room.scores,
                message: `🏆 ${room.players[player].name} gagne !`,
                firstTurn: room.firstTurn
            });

            room.resetTimer = setTimeout(() => {
                room.board = Array(9).fill(null);
                room.firstTurn = 1 - room.firstTurn;
                room.turn = room.firstTurn;
                room.resetTimer = null;

                io.to(room.code).emit('morpion-update', {
                    board: room.board,
                    turn: room.turn,
                    scores: room.scores,
                    firstTurn: room.firstTurn
                });
            }, 1700);

        } else if (room.board.every(Boolean)) {

            io.to(room.code).emit('morpion-result', {
                board: room.board,
                scores: room.scores,
                message: 'Match nul !',
                firstTurn: room.firstTurn
            });

            room.resetTimer = setTimeout(() => {
                room.board = Array(9).fill(null);
                room.firstTurn = 1 - room.firstTurn;
                room.turn = room.firstTurn;
                room.resetTimer = null;

                io.to(room.code).emit('morpion-update', {
                    board: room.board,
                    turn: room.turn,
                    scores: room.scores,
                    firstTurn: room.firstTurn
                });
            }, 1400);

        } else {

            room.turn = 1 - room.turn;

            io.to(room.code).emit('morpion-update', {
                board: room.board,
                turn: room.turn,
                scores: room.scores,
                firstTurn: room.firstTurn
            });
        }
    });

    // =================================
    // BOXE EN LIGNE
    // =================================

    socket.on('boxing-input', data => {

        const room = rooms.get(socket.data.room);

        if (room && room.game === 'boxing' && room.players.length === 2) {
            socket.to(room.code).emit('boxing-input', {
                player: socket.data.playerIndex,
                code: data.code,
                down: !!data.down
            });
        }
    });

    socket.on('boxing-punch', () => {

        const room = rooms.get(socket.data.room);

        if (room && room.game === 'boxing') {
            socket.to(room.code).emit('boxing-punch', {
                player: socket.data.playerIndex
            });
        }
    });

    // =================================
    // ÉCHECS EN LIGNE
    // =================================

    socket.on('chess-state', ({ fen }) => {

        const room = rooms.get(socket.data.room);

        if (
            room &&
            room.game === 'chess' &&
            typeof fen === 'string' &&
            fen.length < 300
        ) {
            socket.to(room.code).emit('chess-state', {
                fen,
                by: socket.data.playerIndex
            });
        }
    });

    // =================================
    // QUITTER UN SALON
    // =================================

    socket.on('leave-room', () => {

        const room = rooms.get(socket.data.room);

        if (!room) return;

        io.to(room.code)
            .except(socket.id)
            .emit('room-error', 'Un joueur a quitté le salon.');

        if (room.resetTimer) {
            clearTimeout(room.resetTimer);
        }

        rooms.delete(room.code);

        socket.leave(room.code);
        socket.data.room = null;
    });

    // =================================
    // DÉCONNEXION
    // =================================

    socket.on('disconnect', () => {

        const room = rooms.get(socket.data.room);

        if (!room) return;

        io.to(room.code).emit(
            'room-error',
            'Un joueur a quitté le salon. Reviens à l’accueil pour recommencer.'
        );

        if (room.resetTimer) {
            clearTimeout(room.resetTimer);
        }

        rooms.delete(room.code);
    });

});

// =====================================
// DÉMARRAGE DU SERVEUR
// =====================================

const PORT = process.env.PORT || 3000;

server.listen(PORT, '0.0.0.0', () => {
    console.log('Arcade Zone server listening on ' + PORT);
});
