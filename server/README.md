# Backend — Bomberman Arena

Serveur autoritaire temps réel (Node.js, TypeScript strict, WebSocket `ws`) de **Bomberman Arena**.
Le serveur est l'unique source de vérité : il gère le lobby (2 à 4 joueurs), la génération sécurisée de la grille `13x13`, les collisions, le cycle de vie des bombes, la destruction des caisses, les bonus, les éliminations et les conditions de fin de partie.

---

## Démarrage rapide

### Local (Node.js 18+)
```bash
cd server
npm ci
npm start
```
Le serveur WebSocket écoute par défaut sur `ws://localhost:8080` (configurable via la variable d'environnement `PORT`).

### Docker (depuis la racine du monorepo)
```bash
docker compose up --build
```

### Qualité & Tests
```bash
npm run lint           # Vérification ESLint + TypeScript
npm test               # Suite Jest (unitaires + intégration WebSocket)
npm run test:coverage  # Suite Jest avec rapport de couverture LCOV
```

---

## Architecture (`server/`)

```text
server/
├── server.ts                         # Point d'entrée HTTP/WebSocket et broadcast global
├── src/
│   ├── engine/
│   │   ├── Grid.ts                   # Grille 13x13 (0: vide, 1: mur, 2: caisse) via node:crypto
│   │   └── Player.ts                 # Position, déplacements, statistiques bonus, état isAlive
│   ├── entities/
│   │   ├── Bomb.ts                   # Minuteur asynchrone, propagation en croix, explosion
│   │   └── Bonus.ts                  # BonusManager (apparition crypto-sécurisée et ramassage)
│   └── network/
│       ├── EventRouter.ts            # Routage central des événements JSON et règles métier
│       └── WebSocketServer.ts        # Wrapper serveur WebSocket orienté objet
└── protocole-websocket.md            # Spécification complète des messages JSON
```

---

## Résumé du protocole WebSocket

Tous les messages suivent l'enveloppe JSON :

```json
{
  "event": "NOM_EVENEMENT",
  "data": {}
}
```

- **Client → Serveur :** `JOIN_LOBBY`, `PLAYER_READY`, `START_GAME`, `GET_GRID`, `PLAYER_MOVE`, `PLACE_BOMB`
- **Serveur → Clients (Broadcast global) :** `LOBBY_UPDATED`, `GAME_STATE`, `GRID_UPDATED`, `POSITION_UPDATED`, `BOMB_PLACED`, `BOMB_EXPLODED`, `BONUS_SPAWNED`, `BONUS_COLLECTED`, `PLAYER_ELIMINATED`, `GAME_OVER`
- **Serveur → Client émetteur (Unicast) :** `ERROR`

Voir [protocole-websocket.md](./protocole-websocket.md) pour le détail exact de chaque payload.
