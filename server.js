const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const rooms = new Map();
app.use(express.static(__dirname));
app.get('/health', (_req, res) => res.json({ ok: true }));

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({length:4}, () => chars[Math.floor(Math.random()*chars.length)]).join(''); }
  while (rooms.has(code));
  return code;
}
function roomPayload(room) {
  return { game: room.game, players: room.players.map(p => p.name) };
}
function winning(board) {
  const lines=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  return lines.some(([a,b,c]) => board[a] && board[a]===board[b] && board[a]===board[c]);
}

io.on('connection', socket => {
  socket.on('create-room', ({game, name}) => {
    if (!['boxing','slide','morpion'].includes(game)) return socket.emit('room-error','Jeu inconnu.');
    const code=makeCode();
    const room={code,game,players:[{id:socket.id,name:String(name||'Joueur 1').slice(0,16)}],board:Array(9).fill(null),turn:0,scores:[0,0],resetTimer:null};
    rooms.set(code,room); socket.join(code); socket.data.room=code; socket.data.playerIndex=0;
    socket.emit('room-created',{code});
  });
  socket.on('join-room', ({code,name}) => {
    const room=rooms.get(String(code||'').toUpperCase());
    if (!room) return socket.emit('room-error','Code de salon introuvable.');
    if (room.players.length>=2) return socket.emit('room-error','Ce salon est déjà complet.');
    room.players.push({id:socket.id,name:String(name||'Joueur 2').slice(0,16)});
    socket.join(room.code); socket.data.room=room.code; socket.data.playerIndex=1;
    socket.emit('room-joined',roomPayload(room));
    io.to(room.code).except(socket.id).emit('player-joined',roomPayload(room));
  });
  socket.on('morpion-move', ({index}) => {
    const room=rooms.get(socket.data.room);
    if (!room || room.game!=='morpion' || room.resetTimer || !Number.isInteger(index) || index<0 || index>8) return;
    const player=socket.data.playerIndex;
    if (player!==room.turn || room.board[index]) return;
    room.board[index]=player===0?'X':'O';
    if (winning(room.board)) {
      room.scores[player]++;
      io.to(room.code).emit('morpion-result',{board:room.board,scores:room.scores,message:`🏆 ${room.players[player].name} remporte cette manche !`});
      room.resetTimer=setTimeout(()=>{room.board=Array(9).fill(null);room.turn=0;room.resetTimer=null;io.to(room.code).emit('morpion-update',{board:room.board,turn:room.turn,scores:room.scores});},1800);
    } else if (room.board.every(Boolean)) {
      io.to(room.code).emit('morpion-result',{board:room.board,scores:room.scores,message:'Match nul !'});
      room.resetTimer=setTimeout(()=>{room.board=Array(9).fill(null);room.turn=0;room.resetTimer=null;io.to(room.code).emit('morpion-update',{board:room.board,turn:room.turn,scores:room.scores});},1500);
    } else {
      room.turn=1-room.turn;
      io.to(room.code).emit('morpion-update',{board:room.board,turn:room.turn,scores:room.scores});
    }
  });
  socket.on('disconnect',()=>{
    const code=socket.data.room, room=rooms.get(code);
    if (!room) return;
    io.to(code).emit('room-error','Un joueur a quitté le salon. Reviens à l’accueil pour recommencer.');
    if(room.resetTimer)clearTimeout(room.resetTimer);
    rooms.delete(code);
  });
});

const PORT=process.env.PORT || 3000;
server.listen(PORT,'0.0.0.0',()=>console.log(`Arcade Zone server listening on ${PORT}`));
