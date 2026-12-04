# Backend - Bomberman Arena

## Lancement du projet

1. Installer les dépendances : `npm install`
2. Lancer le serveur : `npm start`
3. Lancer les tests : `npm test`

## Architecture et Protocole WebSocket

Le serveur centralise la logique métier. Les messages WebSocket utilisent
l'enveloppe `{"event": "...", "data": {...}}`.

### Client -> Serveur

- Rejoindre le lobby : `JOIN_LOBBY` avec `playerId` et éventuellement `name`.
- Déplacement : `PLAYER_MOVE` avec `playerId` et `direction`.
- Bombe : `PLACE_BOMB` avec `playerId`; la position connue du joueur est utilisée.

### Serveur -> Clients

- `BOMB_PLACED` confirme les coordonnées de la bombe.
- `BOMB_EXPLODED` est diffusé après 3000 ms avec `affectedTiles` et
  `destroyedCrates`.
- `GAME_OVER` contient le `winnerId` du survivant, ou `null` en cas de match nul.

Après `GAME_OVER`, le prochain `JOIN_LOBBY` démarre une nouvelle partie et
réinitialise la grille et les joueurs. Le format détaillé est décrit dans
[`protocole-websocket.md`](./protocole-websocket.md).
