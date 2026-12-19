# Documentation Technique & Qualité - Bomberman Arena

## 1. Architecture Client-Serveur

Le projet Bomberman Arena repose sur une architecture "Monorepo" séparant distinctement la logique métier et l'interface :

- Le Serveur (Node.js) agit comme la source de vérité. Il gère la grille (`13x13`), les collisions, les algorithmes d'explosion (en croix avec destruction de caisses) et valide les actions des joueurs.
- Le Client (Vite + PixiJS) est un client dit "léger" et découplé : `InputManager` capte les entrées clavier, `NetworkManager` (ou `MockNetworkManager` hors-ligne) gère le transport WebSocket, `MessageDispatcher` valide les trames entrantes et `EventBus` notifie le moteur de rendu PixiJS (`main.ts`).
- Le packaging final en application de bureau (Windows/Mac/Linux) est assuré par Tauri.

```mermaid
flowchart LR
    subgraph Client["Client (Tauri + Vite + PixiJS)"]
        UI["Rendu PixiJS & UI Menu/Lobby (main.ts)"]
        IM["InputManager (Clavier)"]
        EB["EventBus (Typé)"]
        MD["MessageDispatcher"]
        NM["INetworkManager\n(NetworkManager / MockNetworkManager)"]

        IM -->|"Envoi intentions"| NM
        NM -->|"Trames brutes (unknown)"| MD
        MD -->|"Événements typés"| EB
        EB -->|"Mise à jour affichage"| UI
    end

    subgraph Server["Serveur Node.js (Docker)"]
        WS["WebSocketServer (ws :8080)"]
        ER["EventRouter"]
        ENG["Moteur de Jeu\n(Grid 13x13, Player, Bomb)"]

        WS <-->|"JSON"| ER
        ER <-->|"Validation & État"| ENG
    end

    NM <-->|"WebSocket Temps Réel"| WS
```

### 1.1. Fonctionnalités implémentées en captures d'écran

**Menu principal** : saisie du pseudo et choix du mode *En ligne (Serveur WebSocket)* ou *Hors-ligne (Démo Bot)*.

![Menu principal](screenshots/menu.png)

**Lobby (salon d'attente)** : liste dynamique des joueurs connectés (2 à 4), statut *Prêt* synchronisé en temps réel et bouton *Lancer la partie*.

![Lobby - Salon d'attente](screenshots/lobby.png)

**Arène en partie** : grille `13x13` rendue par PixiJS (murs incassables, caisses destructibles), joueurs, bombes et HUD (statut serveur, joueurs, inventaire de bonus activables, rappel des touches).

![Arène en partie](screenshots/arena-gameplay.png)

**Écran de fin de partie** : modale `GAME_OVER` affichant le vainqueur, avec les actions *Rejouer*, *Lobby* et *Menu*.

![Écran de fin de partie](screenshots/game-over.png)

**Pipeline CI/CD GitHub Actions** : les 7 vérifications du dernier run sur `develop` sont au vert (qualité serveur, qualité client, Cypress E2E, analyse SonarQube, build Docker serveur, build Tauri et SonarCloud Code Analysis).

![Pipeline CI/CD GitHub Actions](screenshots/ci-pipeline.png)

**Dashboard SonarCloud** (`develop`) : Quality Gate *Passed*, couverture de **90,86 %** sur le nouveau code (exigence ≥ 80 %), 0 nouvelle issue, 0 % de duplication et 0 security hotspot.

![Dashboard SonarCloud](screenshots/sonarcloud.png)

## 2. Protocole de Communication (WebSocket)

Les communications s'effectuent en temps réel via le protocole WebSocket (port `8080`). Les trames sont échangées au format JSON `{ "event": "...", "data": { ... } }` (le client accepte également `{ "type": "...", "payload": { ... } }` via `MessageDispatcher`).

```mermaid
sequenceDiagram
    participant C1 as Client A (PixiJS)
    participant S as Serveur Node.js (EventRouter)
    participant C2 as Client B (PixiJS)

    C1->>S: JOIN_LOBBY { lobbyId, playerId, name }
    S-->>C1: LOBBY_UPDATED { lobbyId, status, players }
    S-->>C2: LOBBY_UPDATED { lobbyId, status, players }

    C1->>S: PLAYER_READY { playerId, ready }
    C2->>S: PLAYER_READY { playerId, ready }
    C1->>S: START_GAME { playerId }
    S-->>C1: GAME_STATE { status: playing, grid 13x13, players }
    S-->>C2: GAME_STATE { status: playing, grid 13x13, players }

    C1->>S: PLAYER_MOVE { playerId, direction }
    Note over S: Validation collision (Player + Grid 13x13)
    S-->>C1: POSITION_UPDATED { playerId, x, y, direction }
    S-->>C2: POSITION_UPDATED { playerId, x, y, direction }

    C1->>S: PLACE_BOMB { playerId, x, y }
    S-->>C1: BOMB_PLACED { playerId, x, y }
    S-->>C2: BOMB_PLACED { playerId, x, y }
    Note over S: Délai 3000 ms
    S-->>C1: BOMB_EXPLODED { affectedTiles, destroyedCrates }
    S-->>C2: BOMB_EXPLODED { affectedTiles, destroyedCrates }
    S-->>C1: BONUS_SPAWNED { bonusId, type, x, y }
    S-->>C2: BONUS_SPAWNED { bonusId, type, x, y }

    C1->>S: PLAYER_MOVE (sur la case du bonus)
    S-->>C1: BONUS_COLLECTED { bonusId, playerId, type, slot }
    S-->>C2: BONUS_COLLECTED { bonusId, playerId, type, slot }
    C1->>S: USE_BONUS { playerId, slot }
    S-->>C1: BONUS_ACTIVATED { playerId, slot, type }
    S-->>C2: BONUS_ACTIVATED { playerId, slot, type }

    Note over S: Joueur B dans la zone d'explosion
    S-->>C1: PLAYER_ELIMINATED { playerId, byPlayerId }
    S-->>C2: PLAYER_ELIMINATED { playerId, byPlayerId }
    S-->>C1: GAME_OVER { winnerId, reason: LAST_SURVIVOR }
    S-->>C2: GAME_OVER { winnerId, reason: LAST_SURVIVOR }
```

Les événements d'état de jeu sont diffusés en **broadcast global** à tous les clients connectés ; les erreurs (`ERROR`) sont renvoyées en **unicast** au seul client émetteur. La référence exhaustive (payloads JSON complets et codes d'erreur) est maintenue dans [`server/protocole-websocket.md`](../server/protocole-websocket.md).

### Messages envoyés par le Client vers le Serveur :

- Rejoindre le lobby : `{ "event": "JOIN_LOBBY", "data": { "lobbyId": "default_room", "playerId": "p1", "name": "Joueur1" } }`
- Statut prêt : `{ "event": "PLAYER_READY", "data": { "playerId": "p1", "ready": true } }`
- Lancer la partie (minimum 2 joueurs, tous prêts) : `{ "event": "START_GAME", "data": { "playerId": "p1" } }`
- Demander la grille courante : `{ "event": "GET_GRID", "data": {} }`
- Déplacement : `{ "event": "PLAYER_MOVE", "data": { "playerId": "p1", "direction": "UP" } }` (`UP` | `DOWN` | `LEFT` | `RIGHT`)
- Poser une bombe : `{ "event": "PLACE_BOMB", "data": { "playerId": "p1", "x": 1, "y": 1 } }` (`x`, `y` et `radius` optionnels : position et portée courantes du joueur par défaut)
- Activer un bonus de l'inventaire : `{ "event": "USE_BONUS", "data": { "playerId": "p1", "slot": 1 } }` (`slot` de `1` à `9`, déclenché par les touches chiffres du clavier)

### Messages diffusés (Broadcast) par le Serveur vers les Clients :

- Mise à jour du lobby : `{ "event": "LOBBY_UPDATED", "data": { "lobbyId": "default_room", "status": "waiting", "players": [{ "id": "p1", "name": "Joueur1", "ready": true }] } }`
- Lancement de partie : `{ "event": "GAME_STATE", "data": { "lobbyId": "default_room", "status": "playing", "width": 13, "height": 13, "grid": [[0, 0, 2]], "players": [...] } }` (codes de grille : `0` vide, `1` mur incassable, `2` caisse destructible)
- Position validée : `{ "event": "POSITION_UPDATED", "data": { "playerId": "p1", "x": 1, "y": 0, "direction": "UP" } }`
- Bombe posée : `{ "event": "BOMB_PLACED", "data": { "bombId": "mock-bomb-1", "playerId": "p1", "x": 1, "y": 1, "radius": 2 } }`
- Explosion & destruction de caisses : `{ "event": "BOMB_EXPLODED", "data": { "bombId": "mock-bomb-1", "x": 1, "y": 1, "affectedTiles": [...], "destroyedCrates": [...] } }`
- Apparition d'un bonus (après destruction d'une caisse) : `{ "event": "BONUS_SPAWNED", "data": { "bonusId": "bonus-1", "type": "FIRE_UP", "x": 3, "y": 2 } }` (types : `BOMB_UP`, `FIRE_UP`, `SPEED_UP`, `SKULL`)
- Ramassage d'un bonus (rangé dans l'inventaire, sans effet immédiat) : `{ "event": "BONUS_COLLECTED", "data": { "bonusId": "bonus-1", "playerId": "p1", "type": "FIRE_UP", "slot": 1, "x": 3, "y": 2 } }`
- Activation d'un bonus : `{ "event": "BONUS_ACTIVATED", "data": { "playerId": "p1", "slot": 1, "type": "FIRE_UP" } }`
- Élimination d'un joueur : `{ "event": "PLAYER_ELIMINATED", "data": { "playerId": "p2", "x": 12, "y": 0, "byPlayerId": "p1" } }`
- Fin de partie : `{ "event": "GAME_OVER", "data": { "winnerId": "p1", "reason": "LAST_SURVIVOR" } }` (en cas d'égalité : `winnerId` à `null` et `reason` à `"DRAW"`)
- Synchronisation de grille : `GRID_UPDATED` (`{ "width": 13, "height": 13, "grid": number[][] }`)

### Erreurs renvoyées au seul client émetteur (Unicast) :

- `{ "event": "ERROR", "data": { "code": "...", "message": "..." } }` avec les codes `INVALID_JSON`, `UNKNOWN_EVENT`, `LOBBY_FULL`, `PLAYER_NOT_FOUND`, `NOT_ENOUGH_PLAYERS`, `PLAYERS_NOT_READY`, `PLAYER_ELIMINATED`, `GAME_FINISHED` et `BONUS_NOT_AVAILABLE`.

## 3. Guide de Déploiement et d'Exécution

Prérequis : Node.js (v18+) et npm (ou Docker pour le serveur).
La reproductibilité des environnements est assurée par nos fichiers lock. Pour déployer le projet :

### 3.1. Démarrage Local Standard
1. Cloner le dépôt et se rendre à la racine.
2. Synchroniser l'environnement Serveur : `cd server && npm ci`
3. Synchroniser l'environnement Client : `cd client && npm ci`
4. Démarrer le backend : `npm start` (depuis le dossier `server`)
5. Démarrer le frontend : `npm run dev` (depuis le dossier `client`)

### 3.2. Démarrage Conteneurisé (Docker Serveur)
Conformément au sujet, seul le serveur est conteneurisé (le client ne doit pas l'être) :
```bash
# Démarrage du serveur isolé sur le port 8080
docker compose up --build -d

# Visualisation des flux temps réel
docker compose logs -f bomberman-server

# Arrêt et nettoyage
docker compose down
```

## 4. Bilan Qualitatif (Post-Mortem)

- Gestion de Projet & GitFlow :
  L'utilisation stricte de GitFlow (branches feature, develop) avec protection de branche a très bien fonctionné. L'obligation d'obtenir 2 approbations (reviews) avant chaque merge a considérablement réduit la dette technique.

- Usine logicielle et CI/CD (GitHub Actions) :
  L'automatisation via GitHub Actions (Lint, Tests avec couverture, Build Tauri, Validation Docker) a permis de sécuriser les livraisons. La conteneurisation du serveur est testée et validée à chaque PR grâce au job `build-docker-serveur` qui vérifie le Dockerfile et la configuration Docker Compose. Nous avons également surmonté les défis liés à `npm ci` via des branches hotfix dédiées pour la synchronisation des lockfiles.

- Analyse statique & Couverture de code (SonarQube) :
  SonarCloud s'est révélé redoutable pour maintenir la qualité du code. Il a notamment permis d'identifier et de corriger une vulnérabilité de sécurité sur la génération aléatoire de la grille (remplacement de Math.random par node:crypto), ainsi que d'optimiser l'allocation de la mémoire (push multiples).
  Grâce à la génération continue des rapports LCOV via Jest et leur transfert automatisé à SonarCloud, le dernier run sur `develop` (commit `f22aaa8`, après la PR #51) valide le Quality Gate SonarCloud avec **90,86 % de couverture** sur le nouveau code (exigence ≥ 80 %), **0 nouvelle issue**, **0 % de duplication** et **0 security hotspot** (voir la capture du §1.1). En local, Jest mesure **97,92 % de couverture des lignes côté serveur** et **94,17 % côté client**.

- Stratégie de Tests & Performances :
  Le projet est couvert par trois niveaux de tests :

1. Tests unitaires et d'intégration (Jest) : **166 tests passants** au total, dont **56 côté serveur** (9 suites : grille, joueur, bombes, bonus, routeur d'événements, serveur WebSocket et intégration multi-clients avec broadcast) et **110 côté client** (13 suites : `InputManager`, `NetworkManager`, `MockNetworkManager`, `MessageDispatcher`, `EventBus`, `ArenaRenderer`, `GameUiController`, `BotAi`, etc.).
2. Tests E2E (Cypress) : **8 tests** validant le parcours Menu ➔ Lobby, exécutés en headless dans la CI.
3. Tests dynamiques (k6) : Un test de charge WebSocket a été réalisé sur le serveur Node.js. En simulant 30 joueurs simultanés (ramp-up sur 15s, plateau de 30s) spammant déplacements et bombes, le serveur a encaissé 100% des requêtes (144 sessions complètes, plus de 6700 messages échangés) avec une latence p95 de seulement 2.85ms, sans crasher l'Event Loop.

*(Pour le détail exhaustif de la matrice des tests, des scénarios et de l'outillage CI/CD, consulter le [Plan de Test & Stratégie Qualité](PLAN_DE_TEST.md).)*
