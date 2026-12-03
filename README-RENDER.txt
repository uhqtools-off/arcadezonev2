ARCADE ZONE — DEPLOIEMENT RENDER

IMPORTANT
Le site doit être déployé comme un « Web Service » Node, et non comme un « Static Site ».
Le multijoueur en ligne est actuellement implémenté pour le MORPION. La boxe et le toboggan restent des jeux locaux (leur synchronisation réseau n'est pas encore faite).

FICHIERS À METTRE À LA RACINE DU MÊME DÉPÔT GITHUB
- index.html
- server.js
- package.json

SUR RENDER
1. Va sur https://render.com et choisis New > Web Service.
2. Connecte le dépôt GitHub contenant les trois fichiers ci-dessus.
3. Runtime : Node.
4. Build Command : npm install
5. Start Command : npm start
6. Clique sur Deploy.
7. Ouvre l'adresse *.onrender.com fournie par Render.

POUR JOUER À DEUX
1. Les deux joueurs ouvrent exactement la même adresse Render.
2. Le premier entre son pseudo et clique sur Morpion. Il partage le code affiché.
3. Le deuxième entre son pseudo, saisit le code dans « Rejoindre » et clique sur Rejoindre.
4. La partie démarre sur les deux navigateurs. X commence.

NE PAS déployer en Static Site : Socket.IO a besoin du serveur Node qui tourne en continu.
