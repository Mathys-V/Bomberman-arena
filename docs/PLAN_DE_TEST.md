# Plan de Test & Stratégie Qualité - Bomberman Arena

## 1. Introduction & Objectifs Qualité

Le projet **Bomberman Arena** est un jeu multijoueur en temps réel reposant sur une architecture client-serveur stricte :
- Le **Serveur (Node.js / TypeScript)** est l'unique source de vérité pour la simulation physique, la détection des collisions, la pose et l'explosion des bombes, ainsi que les règles de victoire et défaite afin d'empêcher toute triche.
- Le **Client (PixiJS / TypeScript / Tauri)** est un client léger gérant l'affichage graphique et la capture des entrées utilisateur.
- La communication s'effectue en flux continu bidirectionnel via le protocole **WebSocket**.

### Objectifs de la stratégie de test :
1. **Garantir l'intégrité de la logique métier** : s'assurer que les règles du jeu (grille, déplacements, poses de bombes, explosions en croix, collisions) s'exécutent avec une fiabilité absolue.
2. **Valider le contrat d'interface réseau (Protocole WebSocket)** : vérifier la sérialisation, le routage et le traitement correct des messages JSON échangés entre clients et serveur.
3. **Prouver la robustesse sous charge (Analyse Dynamique)** : démontrer la stabilité de l'Event Loop Node.js et des connexions concurrentes face à des montées en charge extrêmes.
4. **Assurer l'expérience utilisateur de bout-en-bout** : certifier l'enchaînement fluide des actions utilisateur dans le client lourd.
5. **Automatiser le contrôle qualité & packaging** : intégrer les tests, la mesure continue de couverture de code (LCOV) et la validation de la conteneurisation Docker dans le pipeline CI/CD GitHub Actions pour empêcher toute régression avant chaque merge sur `develop` ou `main`.

---

## 2. Pyramide des Tests & Périmètre

La stratégie adoptée applique le modèle de la **Pyramide des Tests** pour équilibrer rapidité de retour (feedback loop) et niveau de confiance :

```
          / \
         /   \       Tests E2E UI (Cypress)
        / E2E \      -> Parcours interface, interaction client
       /-------\
      / Intég.  \    Tests d'Intégration & Charge
     / & Charge  \   -> WebSocket (Jest + ws) & Stress (k6)
    /-------------\
   /   Unitaires   \ Tests Unitaires (Jest / Vitest)
  /_________________\-> Logique métier Grid, Player, Bomb, Bonus, Input (Couverture LCOV > 90%)
```

### Répartition des responsabilités et outillage :

| Niveau de test | Cible | Outil principal | Responsable | Fréquence d'exécution |
| :--- | :--- | :--- | :--- | :--- |
| **Tests Unitaires Serveur** | Moteur de jeu (`Grid`, `Player`, `Bomb`, `Bonus`, `EventRouter`, `WebSocketServer`) | Jest / `ts-jest` | Pôle Backend & DevOps | Chaque commit / PR (CI) |
| **Tests Unitaires Client** | Gestionnaires, rendu & UI (`InputManager`, `NetworkManager`, `MockNetworkManager`, `MessageDispatcher`, `EventBus`, `ArenaRenderer`, `GameUiController`, `BotAi`) | Jest / `ts-jest` | Pôle Frontend & DevOps | Chaque commit / PR (CI) |
| **Tests d'Intégration** | Échanges WebSocket réels & broadcast multi-clients | Jest + client `ws` | Pôle DevOps & Qualité | Chaque commit / PR (CI) |
| **Tests de Charge / Dynamiques**| Tenue sous concurrence WebSocket (30 VUs) | k6 (Grafana k6) | Pôle DevOps (Mathys) | Jalons de release / CI ponctuelle |
| **Tests Bout-en-Bout (E2E)** | Parcours UI & Interactions (Menu / Lobby) | Cypress | Pôle DevOps (SOVAN) | Chaque commit / PR (CI) |
| **Mesure de Couverture** | Rapports LCOV (Backend & Frontend) | Jest `--coverage` -> SonarCloud | Pôle DevOps & Qualité | Chaque commit / PR (CI) |
| **Validation Packaging** | Image Docker Serveur & docker-compose | Docker Buildx / Compose | Pôle DevOps & Qualité | Chaque commit / PR (CI) |

---

## 3. Matrice de Traçabilité & Scénarios de Test Détaillés

### Synthèse des résultats finaux (`develop`, après la PR #51)

| Périmètre | Outil | Suites | Tests passants | Couverture (lignes) |
| :--- | :--- | :---: | :---: | :---: |
| Serveur (unitaires + intégration) | Jest + `ws` | 9 | **56 / 56** | 97,92 % |
| Client (unitaires) | Jest + jsdom | 13 | **110 / 110** | 94,17 % |
| Interface (bout-en-bout) | Cypress | 1 | **8 / 8** | — |
| Charge WebSocket | k6 | 1 scénario | 30 VUs, 0 % d'échec | p95 = 2,85 ms |
| **Total automatisé** | | | **174 tests** | **SonarCloud : 90,86 % (Quality Gate Passed)** |

### 3.1. Logique Métier Serveur (Tests Unitaires Backend - Jest)

| ID | Composant cible | Scénario testé | Données d'entrée | Résultat attendu | Statut |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TU-SRV-01** | `Grid` | Initialisation des dimensions de la grille | `width = 15`, `height = 13` | Grille 2D `13x15` conforme | Validé |
| **TU-SRV-02** | `Grid` | Placement régulier des murs fixes | Coordonnées impaires `(x, y)` | Cellules `(1,1)`, `(1,3)`, `(3,1)` = type `1` (Fixe) | Validé |
| **TU-SRV-03** | `Grid` | Présence de caisses destructibles aléatoires | Génération pseudo-aléatoire sécurisée | Au moins une case de type `2` (Destructible) | Validé |
| **TU-SRV-04** | `Grid` | Protection de la zone de réapparition (Spawn) | Coin supérieur gauche `(0,0)` | Cases `(0,0)`, `(0,1)`, `(1,0)` = type `0` (Vide) | Validé |
| **TU-SRV-05** | `Grid` | Détection d'obstacles et limites de carte | `isObstacle(-1, 0)`, `(15, 0)`, `(1, 1)` | Renvoie `true` pour obstacles et sorties de grille | Validé |
| **TU-SRV-06** | `Player` | Positionnement initial du joueur | Coordonnées `(0, 0)` | `player.x = 0`, `player.y = 0` | Validé |
| **TU-SRV-07** | `Player` | Déplacements multidirectionnels libres | Directions `UP`, `DOWN`, `LEFT`, `RIGHT` | Coordonnées incrémentées / décrémentées | Validé |
| **TU-SRV-08** | `Player` | Détection de collision contre un mur | Direction avec obstacle simulé | Maintien des coordonnées initiales | Validé |
| **TU-SRV-09** | `Bomb` | Instanciation de la bombe | Coordonnées `(5, 5)`, `owner = 'player1'` | Propriétés initialisées, `isExploded = false` | Validé |
| **TU-SRV-10** | `Bomb` | Déclenchement de l'explosion par temporisation | Délai 3000 ms (via fake timers Jest) | `isExploded = true`, callback d'explosion appelé 1x | Validé |
| **TU-SRV-11** | `Bomb` | Calcul de la zone d'impact en croix | Bombe en `(5, 5)`, rayon de 2 cases | 9 cases générées : centre + 4 branches | Validé |
| **TU-SRV-12** | `EventRouter` | Routage des événements `JOIN_LOBBY` et `PLAYER_MOVE` | Payloads JSON valides | Messages de retour typés `LOBBY_UPDATED` / `POSITION_UPDATED` | Validé |
| **TU-SRV-13** | `EventRouter` | Gestion des événements inconnus et JSON invalides | Payload erroné ou chaîne corrompue | Message d'erreur avec code `UNKNOWN_EVENT` / `INVALID_JSON` | Validé |
| **TU-SRV-14** | `WebSocketServer` | Cycle de vie du serveur autonome (`start`/`stop`) | Port éphémère et client `ws` | Démarrage, routage message, déconnexion et arrêt propre | Validé |
| **TU-SRV-15** | `EventRouter` | Gestion du lobby (limite 4 joueurs, `PLAYER_READY`) | 5 `JOIN_LOBBY` successifs, joueur inconnu | 5e joueur refusé (`LOBBY_FULL`), `PLAYER_NOT_FOUND` pour un inconnu | Validé |
| **TU-SRV-16** | `EventRouter` | Lancement de partie `START_GAME` | Moins de 2 joueurs / joueurs non prêts / tous prêts | `NOT_ENOUGH_PLAYERS` ou `PLAYERS_NOT_READY`, sinon `GAME_STATE` avec grille `13x13` | Validé |
| **TU-SRV-17** | `EventRouter` | Explosion différée et destruction de caisses | `PLACE_BOMB` + fake timers 3000 ms | `BOMB_EXPLODED` diffusé, caisses retirées de la grille | Validé |
| **TU-SRV-18** | `Bonus` (`BonusManager`) | Apparition, ramassage et réinitialisation des bonus | RNG déterministe, probabilité, case déjà occupée | `spawnBonus` / `trySpawnAt` / `collectAt` / `clear` conformes | Validé |
| **TU-SRV-19** | `EventRouter` | Cycle de vie d'un bonus (`BONUS_SPAWNED` ➔ `BONUS_COLLECTED` ➔ `USE_BONUS`) | Caisse détruite puis déplacement sur la case, activation du slot | Bonus rangé dans l'inventaire, effet (`BOMB_UP`) appliqué seulement après activation | Validé |
| **TU-SRV-20** | `EventRouter` | Élimination et fin de partie `GAME_OVER` | Joueurs dans la zone d'explosion | `PLAYER_ELIMINATED`, actions bloquées, `GAME_OVER` (`LAST_SURVIVOR` ou `DRAW` avec `winnerId = null`) émis une seule fois | Validé |

---

### 3.2. Interface & Gestionnaires Client (Tests Unitaires Frontend - Jest & jsdom)

| ID | Composant cible | Scénario testé | Données d'entrée | Résultat attendu | Statut |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TU-CLI-01** | `InputManager` | Capture des entrées de déplacement complètes | `ArrowUp`/`KeyW`, `ArrowDown`/`KeyS`, `ArrowLeft`/`KeyA`, `ArrowRight`/`KeyD` | Émission de `PLAYER_MOVE` avec la direction adéquate | Validé |
| **TU-CLI-02** | `InputManager` | Capture de l'entrée de pose de bombe | Touche clavier `Space` (`keydown`) | Émission événement `{ type: "PLACE_BOMB", payload: {} }` | Validé |
| **TU-CLI-03** | `InputManager` | Filtrage des touches non assignées | Touche non configurée (`KeyQ`) | Aucun message émis, aucun effet secondaire | Validé |
| **TU-CLI-04** | `NetworkManager` | Initialisation avec URL explicite ou par défaut | URL paramétrée ou appel vide | `new WebSocket` appelé avec l'URL cible | Validé |
| **TU-CLI-05** | `NetworkManager` | Callbacks de connexion (`onopen`, `onclose`, `onerror`)| Simulation événements socket | Exécution des logs sans lever d'exception | Validé |
| **TU-CLI-06** | `NetworkManager` | Expédition de message conditionnelle | Socket ouvert vs socket fermé/déconnecté | Envoi réel si ouvert, rejet gracieux sinon | Validé |
| **TU-CLI-07** | `NetworkManager` | Réception et traitement de messages entrants | Message JSON valide vs invalide | Appel callback de mise à jour ou catch gracieux | Validé |
| **TU-CLI-08** | `InputManager` | Activation d'un bonus d'inventaire | Touches `Digit1`..`Digit9` / pavé numérique | Émission de `USE_BONUS` avec le `slot` correspondant | Validé |
| **TU-CLI-09** | `MessageDispatcher` | Validation et routage des trames entrantes | `POSITION_UPDATED`, `BOMB_*`, `GRID_UPDATED`, `LOBBY_UPDATED`, `BONUS_*`, `PLAYER_ELIMINATED`, `GAME_OVER`, trame inconnue | Événement typé publié sur l'`EventBus`, `false` pour une trame inconnue ou malformée | Validé |
| **TU-CLI-10** | `EventBus` | Publication / abonnement typés | Plusieurs écouteurs, désabonnement, `clear()` | Notification de chaque écouteur, aucun appel après désabonnement | Validé |
| **TU-CLI-11** | `ArenaRenderer` | Rendu PixiJS de l'arène | Déplacements, bombes, explosions, bonus, élimination, `GAME_STATE` tardif | Couches et sprites à jour, nettoyage propre à la destruction | Validé |
| **TU-CLI-12** | `GameUiController` | Parcours UI Menu ➔ Lobby ➔ Partie ➔ Fin | Pseudo invalide/valide, mode En ligne/Hors-ligne, bouton Prêt, `GAME_OVER` / match nul | Erreurs affichées, HUD mis à jour, modale de fin avec *Rejouer* / *Lobby* / *Menu* | Validé |
| **TU-CLI-13** | `BotAi` | Décisions de l'IA du mode hors-ligne | Croix de danger, caisses, bonus proches | Fuite vers une case sûre, pose de bombe utile, ramassage prioritaire des bonus | Validé |
| **TU-CLI-14** | `MockNetworkManager` | Simulation serveur hors-ligne (`?mock=true`) | Partie complète Lobby ➔ Start ➔ Bonus ➔ Bombe ➔ Game Over | Mêmes événements que le serveur réel, minuteries annulées au `disconnect()` | Validé |
| **TU-CLI-15** | `ArenaConfig` / `ArenaLogic` / `SpriteAtlas` / `types/game` | Utilitaires de rendu et parseurs de protocole | Grille `13x13`, coins de spawn, atlas de sprites, enveloppes JSON | Calculs et parsing conformes au protocole serveur | Validé |

---

### 3.3. Intégration Réseau & Échanges Temps Réel (Tests d'Intégration - Jest + ws)

| ID | Périmètre | Scénario testé | Procédure de test | Résultat attendu | Statut |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TI-NET-01** | Communication Client-Serveur | Boucle complète de déplacement | Démarrage serveur sur port 8085, émission `PLAYER_MOVE` par client réel | Réception asynchrone d'un message `POSITION_UPDATED` | Validé |
| **TI-NET-02** | Cycle de vie connexion | Déconnexion propre d'un client | Fermeture socket client | Libération des ressources et fermeture sans fuite mémoire | Validé |
| **TI-NET-03** | Broadcast multi-clients | Diffusion d'un déplacement | 2 clients `ws` connectés, `PLAYER_MOVE` du premier | Le second client reçoit aussi `POSITION_UPDATED` | Validé |
| **TI-NET-04** | Broadcast multi-clients | Diffusion des bombes | `PLACE_BOMB` avec plusieurs clients connectés | Tous les clients reçoivent `BOMB_PLACED` puis `BOMB_EXPLODED` | Validé |
| **TI-NET-05** | Unicast des erreurs | Trame JSON invalide | Message corrompu envoyé par un client | `ERROR` reçu uniquement par l'émetteur | Validé |
| **TI-NET-06** | Broadcast fin de partie | Élimination décisive | Joueur touché par une explosion | Tous les clients reçoivent `PLAYER_ELIMINATED` puis `GAME_OVER` | Validé |
| **TI-NET-07** | Broadcast bonus | Ramassage d'un bonus | Déplacement sur une case bonus | `BONUS_COLLECTED` diffusé avec son `slot` d'inventaire | Validé |

---

### 3.4. Analyse Dynamique & Test de Charge (k6 Stress Test)

- **Fichier de script** : `tests/load/websocket-stress.js`
- **Scénario d'exécution** :
  - Étape 1 (Ramp-up) : 0 à 30 utilisateurs virtuels (VUs) en 15 secondes.
  - Étape 2 (Plateau) : 30 VUs connectés simultanément pendant 30 secondes.
  - Étape 3 (Cool-down) : 30 à 0 VUs en 10 secondes.
- **Charge utile simulée** :
  - Déplacements constants (`PLAYER_MOVE` toutes les 500 ms par VU).
  - Poses de bombes cadencées (`PLACE_BOMB` toutes les 2 000 ms par VU).
- **Seuils d'acceptation (Thresholds SLA)** :
  - `ws_connecting : p(95) < 500 ms` (95% des poignées de main sous 500 ms).
  - Taux d'échec de négociation (Code 101 Switching Protocols) = 0%.
- **Bilan mesuré** :
  - **144 sessions WebSocket complètes** menées à leur terme.
  - **6 700+ messages JSON traités** sans dégradation de l'Event Loop Node.js.
  - **Latence de connexion p95 observée : 2.85 ms** (largement en-deçà des 500 ms autorisés).

---

### 3.5. Tests Bout-en-Bout Interface (Cypress E2E - Rôle DevOps SOVAN)

- **Fichier de script** : `client/cypress/e2e/menu.cy.ts`
- **Objectif** : Simuler et valider le parcours complet d'un joueur dans l'interface graphique (Menu principal, saisie du pseudo, validation des erreurs, transition vers le Lobby et gestion des états d'attente).
- **Scénarios couverts (8 tests automatisés 100% passants)** :
  - **TU-E2E-01** : Affichage conforme du titre principal (*Bomberman Arena*).
  - **TU-E2E-02** : Présence et visibilité du champ de saisie du pseudo et du bouton de soumission.
  - **TU-E2E-03** : Déclenchement et affichage du message d'erreur si le pseudo est vide (*au moins 2 caractères*).
  - **TU-E2E-04** : Déclenchement de l'erreur si le pseudo ne comporte qu'un seul caractère.
  - **TU-E2E-05** : Validation de la saisie d'un pseudo valide (`Bob`), masquage du menu et bascule vers l'écran Lobby (`[data-cy="lobby-screen"]`).
  - **TU-E2E-06** : Validation de la soumission du formulaire via la touche clavier `Entrée`.
  - **TU-E2E-07** : Affichage des informations du joueur connecté dans le Lobby et statut initial *Non prêt*.
  - **TU-E2E-08** : Interaction avec le bouton *Prêt*, mise à jour dynamique de l'état graphique (*Prêt !* / *Non prêt*).

---

## 4. Environnement d'Exécution, Outillage & Intégration CI/CD

### 4.1. Commandes de reproduction locale (Guide Évaluateur / Développeur)

Afin de garantir la reproductibilité des tests sur n'importe quel poste de travail, les commandes normalisées sont les suivantes :

```bash
# 1. Tests Unitaires & Intégration Serveur (Node.js / Jest)
cd server
npm test

# 2. Tests avec Couverture LCOV Serveur (~98 % des lignes)
cd server
npm run test:coverage

# 3. Tests Unitaires Client Léger (Jest / jsdom)
cd client
npm test

# 4. Tests avec Couverture LCOV Client (~94 % des lignes)
cd client
npm run test:coverage

# 5. Tests Bout-en-Bout Interface (Cypress E2E)
cd client
npm run cypress:run

# 6. Vérification de la conformité du style et règles statiques (ESLint)
cd server && npm run lint
cd ../client && npm run lint

# 7. Exécution du test de charge dynamique (k6)
# Prérequis : Serveur démarré en arrière-plan via 'cd server && npm start'
k6 run tests/load/websocket-stress.js

# 8. Validation de la conteneurisation Docker Serveur
docker compose config
docker compose up --build -d
```

### 4.2. Pipeline d'Intégration Continue (GitHub Actions)

Tous les scénarios de test et de validation de packaging sont intégrés dans le workflow `.github/workflows/ci.yml` et s'exécutent automatiquement à chaque proposition de Pull Request ou de Push vers les branches `develop` et `main` :

1. **Job `qualite-serveur`** : installe les dépendances via `npm install`, applique les règles ESLint, puis exécute l'intégralité de la suite Jest backend avec génération du rapport de couverture LCOV (`npm run test:coverage`). Le rapport est sauvegardé comme artefact GitHub Actions.
2. **Job `qualite-client`** : vérifie la compilation TypeScript, le linting et les tests Jest avec couverture LCOV de l'interface client, puis sauvegarde le rapport comme artefact.
3. **Job `tests-e2e-client`** : démarre le serveur Vite et exécute la suite complète des tests de bout-en-bout Cypress en mode headless. En cas d'échec, les captures d'écran sont automatiquement archivées comme artefacts pour analyse.
4. **Job `analyse-sonarqube`** : s'exécute après la fin des jobs de test, télécharge les artefacts de couverture LCOV serveur et client, et déclenche le scanner SonarCloud pour alimenter le Quality Gate avec les métriques réelles.
5. **Job `build-docker-serveur`** : valide la construction de l'image Docker du serveur (`server/Dockerfile`) via Buildx et vérifie l'intégrité syntaxique du fichier `docker-compose.yml`.
6. **Job `build-tauri`** : compile l'application cliente et vérifie l'intégrité du binaire de bureau généré (conditionné au succès des tests unitaires et E2E).

---

## 5. Critères d'Acceptation & Métriques de Qualité (Quality Gate)

### 5.1. Critères d'entrée et de sortie (Definition of Done)

Pour qu'une fonctionnalité ou un correctif soit accepté dans la branche d'intégration `develop` :
- [x] **Succès des tests automatisés** : 100% des tests unitaires et d'intégration doivent être passants (aucun test ignoré ou en échec).
- [x] **Couverture de code Backend & Client** : Le taux de couverture global dépasse 80% (exigence Quality Gate SonarCloud) avec un résultat réel de 90,86 % mesuré par SonarCloud sur `develop` (97,92 % des lignes côté serveur et 94,17 % côté client en local).
- [x] **Conformité statique** : Zéro erreur de linting retournée par ESLint / Prettier.
- [x] **Validation SonarCloud** : La Pull Request doit obligatoirement obtenir le statut **Quality Gate : PASSED**.
- [x] **Packaging Serveur & Client au vert** : Le build Docker serveur et la compilation Tauri client doivent réussir sans avertissement bloquant.
- [x] **Double revue par les pairs** : Approbation formelle d'au moins 2 relecteurs, dont au moins 1 membre de l'équipe Qualité/DevOps.
- [x] **Non-régression des performances** : En cas de modification réseau, la latence moyenne de handshake doit demeurer inférieure à 5 ms sous charge k6.

### 5.2. Gestion des anomalies et processus Hotfix

En cas de défaillance détectée par la CI ou lors des sessions de test de charge :
1. **Isolation immédiate** : gel du merge de la PR concernée ou création d'une branche `hotfix/<nom-anomalie>` issue de `develop`.
2. **Reproduction par un test (TDD)** : écriture préalable d'un cas de test unitaire ou d'intégration reproduisant fidèlement le bogue constaté.
3. **Correction & vérification** : résolution de l'anomalie, validation locale complète de la suite Jest, puis réintégration via Pull Request dédiée.
