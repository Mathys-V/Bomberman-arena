# Protocole WebSocket — Bomberman Arena

L'architecture isole strictement la logique métier (Serveur Node.js) de l'affichage et des entrées (Client Vite + PixiJS).
Toutes les communications temps réel transitent en JSON sur WebSocket (`ws://localhost:8080`) selon l'enveloppe :

```json
{
  "event": "NOM_EVENEMENT",
  "data": {}
}
```

Les événements d'état de jeu sont diffusés en **broadcast global** à tous les clients ouverts (`client.readyState === WebSocket.OPEN`). Les événements `ERROR` sont renvoyés en **unicast** au client émetteur.

---

## 1. Requêtes : Client → Serveur

### `JOIN_LOBBY` — Rejoindre le salon (2 à 4 joueurs)
```json
{
  "event": "JOIN_LOBBY",
  "data": {
    "lobbyId": "default_room",
    "playerId": "p1",
    "name": "Alice",
    "ready": false
  }
}
```

### `PLAYER_READY` — Basculer ou définir le statut prêt
```json
{
  "event": "PLAYER_READY",
  "data": {
    "playerId": "p1",
    "ready": true
  }
}
```

### `START_GAME` — Lancer la partie (minimum 2 joueurs tous prêts)
```json
{
  "event": "START_GAME",
  "data": {
    "playerId": "p1"
  }
}
```

### `GET_GRID` — Demander la grille `13x13` courante
```json
{
  "event": "GET_GRID",
  "data": {}
}
```

### `PLAYER_MOVE` — Intention de déplacement
Directions acceptées : `"UP"`, `"DOWN"`, `"LEFT"`, `"RIGHT"`.
```json
{
  "event": "PLAYER_MOVE",
  "data": {
    "playerId": "p1",
    "direction": "RIGHT"
  }
}
```

### `PLACE_BOMB` — Poser une bombe
Les champs `x`, `y` et `radius` sont optionnels : par défaut, le serveur utilise la position courante et la portée (`bombRadius`) du joueur.
```json
{
  "event": "PLACE_BOMB",
  "data": {
    "playerId": "p1",
    "x": 2,
    "y": 2
  }
}
```

---

## 2. Événements : Serveur → Clients (Broadcast)

### `LOBBY_UPDATED` — Mise à jour du salon
```json
{
  "event": "LOBBY_UPDATED",
  "data": {
    "lobbyId": "default_room",
    "status": "waiting",
    "players": [
      { "id": "p1", "name": "Alice", "ready": true, "x": 0, "y": 0 },
      { "id": "p2", "name": "Bob", "ready": true, "x": 12, "y": 0 }
    ]
  }
}
```

### `GAME_STATE` — Lancement de partie et grille officielle `13x13`
Codes de la matrice `grid[y][x]` : `0` = vide, `1` = mur incassable, `2` = caisse destructible.
```json
{
  "event": "GAME_STATE",
  "data": {
    "lobbyId": "default_room",
    "status": "playing",
    "width": 13,
    "height": 13,
    "grid": [[0, 0, 2]],
    "players": [
      { "id": "p1", "name": "Alice", "ready": true, "x": 0, "y": 0 },
      { "id": "p2", "name": "Bob", "ready": true, "x": 12, "y": 0 }
    ]
  }
}
```

### `GRID_UPDATED` — Synchronisation de la grille `13x13`
```json
{
  "event": "GRID_UPDATED",
  "data": {
    "width": 13,
    "height": 13,
    "grid": [[0, 0, 2]]
  }
}
```

### `POSITION_UPDATED` — Nouvelle position validée d'un joueur
```json
{
  "event": "POSITION_UPDATED",
  "data": {
    "playerId": "p1",
    "x": 1,
    "y": 0,
    "direction": "RIGHT"
  }
}
```

### `BOMB_PLACED` — Confirmation immédiate de pose de bombe
```json
{
  "event": "BOMB_PLACED",
  "data": {
    "bombId": "bomb-1",
    "playerId": "p1",
    "x": 2,
    "y": 2,
    "radius": 2
  }
}
```

### `BOMB_EXPLODED` — Explosion après délai (défaut : 3000 ms)
```json
{
  "event": "BOMB_EXPLODED",
  "data": {
    "bombId": "bomb-1",
    "x": 2,
    "y": 2,
    "affectedTiles": [{ "x": 2, "y": 2 }, { "x": 3, "y": 2 }],
    "destroyedCrates": [{ "x": 3, "y": 2 }]
  }
}
```

### `BONUS_SPAWNED` — Apparition d'un bonus après destruction d'une caisse
Types possibles : `"FIRE_UP"`, `"SPEED_UP"`, `"BOMB_UP"`, `"SKULL"`.
```json
{
  "event": "BONUS_SPAWNED",
  "data": {
    "bonusId": "bonus-1",
    "type": "FIRE_UP",
    "x": 3,
    "y": 2
  }
}
```

### `BONUS_COLLECTED` — Ramassage d'un bonus par un joueur
```json
{
  "event": "BONUS_COLLECTED",
  "data": {
    "bonusId": "bonus-1",
    "playerId": "p1",
    "type": "FIRE_UP",
    "x": 3,
    "y": 2
  }
}
```

### `PLAYER_ELIMINATED` — Joueur touché par une explosion
```json
{
  "event": "PLAYER_ELIMINATED",
  "data": {
    "playerId": "p2",
    "x": 12,
    "y": 0,
    "byPlayerId": "p1"
  }
}
```

### `GAME_OVER` — Fin de partie (`LAST_SURVIVOR` ou `DRAW`)
```json
{
  "event": "GAME_OVER",
  "data": {
    "winnerId": "p1",
    "reason": "LAST_SURVIVOR"
  }
}
```
En cas d'égalité (aucun survivant), `winnerId` vaut `null` et `reason` vaut `"DRAW"`.

---

## 3. Erreurs : Serveur → Client émetteur (Unicast)

### `ERROR`
```json
{
  "event": "ERROR",
  "data": {
    "code": "PLAYERS_NOT_READY",
    "message": "Tous les joueurs doivent être prêts avant le lancement."
  }
}
```

| Code | Signification |
|---|---|
| `INVALID_JSON` | Trame reçue non parseable en JSON |
| `UNKNOWN_EVENT` | Nom d'événement non reconnu |
| `LOBBY_FULL` | Le salon a déjà atteint la limite de 4 joueurs |
| `PLAYER_NOT_FOUND` | `PLAYER_READY` envoyé par un joueur absent du salon |
| `NOT_ENOUGH_PLAYERS` | `START_GAME` demandé avec moins de 2 joueurs |
| `PLAYERS_NOT_READY` | `START_GAME` demandé alors qu'au moins un joueur n'est pas prêt |
| `PLAYER_ELIMINATED` | Action (`PLAYER_MOVE` / `PLACE_BOMB`) d'un joueur déjà éliminé |
| `GAME_FINISHED` | Action envoyée après `GAME_OVER` |
