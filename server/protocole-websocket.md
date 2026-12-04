# Protocole WebSocket - Bomberman Arena

Le serveur applique les règles du jeu et diffuse les événements officiels sous
la forme `{"event": "...", "data": {...}}`.

## Requêtes : client -> serveur

- Rejoindre le lobby : `{"event":"JOIN_LOBBY","data":{"playerId":"p1","name":"Joueur 1"}}`
- Se déplacer : `{"event":"PLAYER_MOVE","data":{"playerId":"p1","direction":"UP"}}`
- Poser une bombe : `{"event":"PLACE_BOMB","data":{"playerId":"p1"}}`

Le serveur utilise la position connue du joueur pour poser la bombe. `x` et `y`
peuvent être fournis si le joueur n'a pas encore été enregistré.

## Événements : serveur -> clients

- Bombe posée : `BOMB_PLACED`, avec `playerId`, `x` et `y`.
- Explosion : `BOMB_EXPLODED`, diffusé à tous les clients après une mèche de
  3000 ms. `affectedTiles` contient les coordonnées touchées et
  `destroyedCrates` celles des caisses détruites.
- Fin de partie : `GAME_OVER`, diffusé après l'explosion qui détermine le
  résultat. `winnerId` contient l'identifiant du dernier survivant, ou `null`
  si tous les joueurs ont été éliminés; `reason` vaut
  `last_player_standing` ou `draw`.

Un `JOIN_LOBBY` reçu après `GAME_OVER` commence une nouvelle partie : les
joueurs et la grille sont réinitialisés, et les bombes de la partie précédente
ne peuvent pas affecter la nouvelle.
