import { PLAYER_SLOTS } from "../core/ArenaConfig";
import { INetworkManager } from "./INetworkManager";
import { decideBotAction } from "./BotAi";
import {
  BonusType,
  Direction,
  GridCoordinate,
  isDirection,
  PlayerPositionUpdate,
} from "../types/game";

const DIRECTION_OFFSETS: Readonly<Record<Direction, readonly [number, number]>> =
  {
    UP: [0, -1],
    DOWN: [0, 1],
    LEFT: [-1, 0],
    RIGHT: [1, 0],
  };

const EXPLOSION_DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const BONUS_ROTATION: readonly BonusType[] = [
  "BOMB_UP",
  "FIRE_UP",
  "SPEED_UP",
];
const MAX_BONUS_SLOTS = 9;

interface BotPreset {
  readonly id: string;
  readonly name: string;
  readonly defaultSpawn: GridCoordinate;
}

const BOT_PRESETS: readonly BotPreset[] = [
  {
    id: PLAYER_SLOTS[1].id,
    name: "Bot Rouge",
    defaultSpawn: PLAYER_SLOTS[1].spawn,
  },
  {
    id: PLAYER_SLOTS[2].id,
    name: "Bot Vert",
    defaultSpawn: PLAYER_SLOTS[2].spawn,
  },
  {
    id: PLAYER_SLOTS[3].id,
    name: "Bot Or",
    defaultSpawn: PLAYER_SLOTS[3].spawn,
  },
];

/**
 * Options avancées du simulateur hors-ligne pour activer la partie complète
 * (lobby multi-joueurs, bonus, éliminations et fin de partie) tout en gardant
 * la compatibilité avec les tests unitaires simples.
 */
export interface MockNetworkOptions {
  readonly fullSimulation?: boolean;
  readonly p1Start?: GridCoordinate;
  readonly p2Start?: GridCoordinate;
  readonly botCount?: number;
  readonly bonusDropChance?: number;
}

interface ActiveBomb {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly ownerId: string;
}

interface SpawnedBonus {
  readonly bonusId: string;
  readonly type: BonusType;
  readonly x: number;
  readonly y: number;
}

interface BotAgent {
  readonly id: string;
  readonly name: string;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  alive: boolean;
  maxBombs: number;
  bombRadius: number;
  speed: number;
}

/**
 * Simulateur réseau hors-ligne (MockNetworkManager).
 * Répond à l'exigence formelle du cahier des charges :
 * "Capacité à lancer et tester l'interface graphique hors ligne avec de fausses données".
 */
export class MockNetworkManager implements INetworkManager {
  private readonly listeners: Array<(data: unknown) => void>;
  private readonly bombTimers: Set<ReturnType<typeof setTimeout>>;
  private readonly activeBombs: Map<string, ActiveBomb>;
  private readonly activeBonuses: Map<string, SpawnedBonus>;
  private readonly p1BonusInventory: BonusType[];
  private readonly mutableMap: string[][] | null;
  private readonly bombDelayMs: number;
  private readonly baseBombRadius: number;
  private readonly fullSimulation: boolean;
  private readonly bonusDropChance: number;
  private readonly p1Start: GridCoordinate;
  private readonly customP2Start?: GridCoordinate;
  private bots: BotAgent[];
  private botCount: number;
  private p1X: number;
  private p1Y: number;
  private p1Alive: boolean;
  private p1MaxBombs: number;
  private p1BombRadius: number;
  private p1Name: string;
  private p1Ready: boolean;
  private bombSequence: number;
  private bonusSequence: number;
  private gameFinished: boolean;
  private botTimer: ReturnType<typeof setInterval> | null = null;
  private botMoveCounter: number = 0;

  /**
   * Initialise le gestionnaire simulé.
   *
   * @param mapLayout Schéma de la carte optionnel pour les collisions et caisses destructibles.
   * @param bombDelayMs Délai en millisecondes avant explosion d'une bombe (défaut : 2000).
   * @param bombRadius Portée d'explosion en nombre de cases (défaut : 2).
   * @param options Options de simulation avancée, nombre de bots et positions de départ.
   */
  constructor(
    mapLayout?: readonly string[],
    bombDelayMs: number = 2000,
    bombRadius: number = 2,
    options: MockNetworkOptions = {},
  ) {
    this.listeners = [];
    this.bombTimers = new Set();
    this.activeBombs = new Map();
    this.activeBonuses = new Map();
    this.p1BonusInventory = [];
    this.mutableMap = mapLayout ? mapLayout.map((row) => row.split("")) : null;
    this.bombDelayMs = bombDelayMs;
    this.baseBombRadius = bombRadius;
    this.fullSimulation = options.fullSimulation ?? false;
    this.bonusDropChance = options.bonusDropChance ?? 0.2;
    this.p1Start = options.p1Start ?? { x: 1, y: 1 };
    this.customP2Start = options.p2Start;
    this.botCount = Math.min(3, Math.max(1, options.botCount ?? 1));
    this.p1X = this.p1Start.x;
    this.p1Y = this.p1Start.y;
    this.p1Alive = true;
    this.p1MaxBombs = 1;
    this.p1BombRadius = bombRadius;
    this.p1Name = "Player1";
    this.p1Ready = false;
    this.bombSequence = 0;
    this.bonusSequence = 0;
    this.gameFinished = false;
    this.bots = this.createBotAgents();
  }

  private createBotAgents(): BotAgent[] {
    const result: BotAgent[] = [];
    for (let i = 0; i < this.botCount; i += 1) {
      const preset = BOT_PRESETS[i];
      const spawn = this.resolveBotSpawn(i, preset);
      result.push({
        id: preset.id,
        name: preset.name,
        x: spawn.x,
        y: spawn.y,
        lastX: spawn.x,
        lastY: spawn.y,
        alive: true,
        maxBombs: 1,
        bombRadius: this.baseBombRadius,
        speed: 1,
      });
    }
    return result;
  }

  private resolveBotSpawn(index: number, preset: BotPreset): GridCoordinate {
    if (index > 0) {
      return preset.defaultSpawn;
    }
    if (this.customP2Start) {
      return this.customP2Start;
    }
    if (this.fullSimulation) {
      return preset.defaultSpawn;
    }
    return { x: 11, y: 11 };
  }

  /**
   * Simule la connexion réseau réussie.
   */
  public connect(): void {
    console.log(
      "[MockNetworkManager] Mode hors-ligne activé (simulation locale).",
    );
  }

  /**
   * Enregistre un écouteur de messages simulés.
   *
   * @param callback Fonction recevant les données générées.
   */
  public listen(callback: (data: unknown) => void): void {
    this.listeners.push(callback);
  }

  /**
   * Diffuse un message simulé à tous les écouteurs enregistrés.
   *
   * @param data Objet de données simulé.
   */
  private broadcast(data: unknown): void {
    for (const listener of this.listeners) {
      listener(data);
    }
  }

  /**
   * Modifie le nombre de bots IA (1 à 3) et met à jour le lobby immédiatement.
   */
  public setBotCount(count: number): void {
    this.botCount = Math.min(3, Math.max(1, Math.floor(count)));
    this.bots = this.createBotAgents();
    this.emitLobbySnapshot();
  }

  /**
   * Intercepte un message envoyé par le client et simule la réponse du serveur.
   *
   * @param message Message émis par l'InputManager ou le Lobby.
   */
  public sendMessage(message: object): void {
    const record = message as Record<string, unknown>;
    const actionType =
      typeof record.type === "string" ? record.type : record.event;
    const payload = (record.payload ?? record.data) as
      | Record<string, unknown>
      | undefined;

    switch (actionType) {
      case "PLAYER_MOVE": {
        const rawDirection = payload?.direction;
        if (isDirection(rawDirection)) {
          this.handlePlayerMove(rawDirection);
        }
        break;
      }
      case "PLACE_BOMB":
        this.handlePlaceBomb("p1", this.p1X, this.p1Y, this.p1BombRadius);
        break;
      case "USE_BONUS":
        if (typeof payload?.slot === "number") {
          this.activateBonus(payload.slot);
        }
        break;
      case "JOIN_LOBBY":
        this.handleJoinLobby(payload);
        break;
      case "PLAYER_READY":
        this.handlePlayerReady(payload);
        break;
      case "SET_BOT_COUNT":
        if (typeof payload?.botCount === "number") {
          this.setBotCount(payload.botCount);
        }
        break;
      case "START_GAME":
        this.handleStartGame();
        break;
      default:
        break;
    }
  }

  /**
   * Traite le déplacement de J1 en appliquant collisions, bombes actives et bonus.
   *
   * @param direction Direction souhaitée.
   */
  private handlePlayerMove(direction: Direction): void {
    if (this.gameFinished || !this.p1Alive) {
      return;
    }

    const [dx, dy] = DIRECTION_OFFSETS[direction];
    const nextX = this.p1X + dx;
    const nextY = this.p1Y + dy;

    if (!this.canMoveTo(nextX, nextY)) {
      return;
    }

    this.p1X = nextX;
    this.p1Y = nextY;

    this.broadcast({
      event: "POSITION_UPDATED",
      data: {
        playerId: "p1",
        x: this.p1X,
        y: this.p1Y,
        direction,
      },
    });

    if (this.fullSimulation) {
      this.checkBonusPickup("p1", this.p1X, this.p1Y);
    }
  }

  /**
   * Compte le nombre de bombes actuellement actives pour un joueur ou bot donné.
   */
  private countActiveBombsFor(playerId: string): number {
    let count = 0;
    for (const bomb of this.activeBombs.values()) {
      if (bomb.ownerId === playerId) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Indique si une bombe active occupe déjà une case donnée.
   */
  private hasBombAt(x: number, y: number): boolean {
    for (const bomb of this.activeBombs.values()) {
      if (bomb.x === x && bomb.y === y) {
        return true;
      }
    }
    return false;
  }

  /**
   * Simule la pose d'une bombe aux coordonnées indiquées
   * et programme son explosion asynchrone.
   */
  private handlePlaceBomb(
    ownerId: string,
    bombX: number,
    bombY: number,
    radius: number,
  ): void {
    if (this.gameFinished) {
      return;
    }
    if (ownerId === "p1" && !this.p1Alive) {
      return;
    }
    const maxBombs =
      ownerId === "p1"
        ? this.p1MaxBombs
        : (this.bots.find((b) => b.id === ownerId)?.maxBombs ?? 1);
    if (this.fullSimulation && this.countActiveBombsFor(ownerId) >= maxBombs) {
      return;
    }
    if (this.fullSimulation && this.hasBombAt(bombX, bombY)) {
      return;
    }

    this.bombSequence += 1;
    const bombId = `mock-bomb-${this.bombSequence}`;
    this.activeBombs.set(bombId, { x: bombX, y: bombY, radius, ownerId });

    this.broadcast({
      event: "BOMB_PLACED",
      data: {
        bombId,
        playerId: ownerId,
        x: bombX,
        y: bombY,
        radius,
      },
    });

    const timer = setTimeout(() => {
      this.bombTimers.delete(timer);
      this.activeBombs.delete(bombId);
      const { affectedTiles, destroyedCrates } = this.computeExplosion(
        bombX,
        bombY,
        radius,
      );

      this.broadcast({
        event: "BOMB_EXPLODED",
        data: {
          bombId,
          x: bombX,
          y: bombY,
          affectedTiles,
          destroyedCrates,
        },
      });

      if (this.fullSimulation) {
        this.applyExplosionConsequences(
          ownerId,
          affectedTiles,
          destroyedCrates,
        );
      }
    }, this.bombDelayMs);

    this.bombTimers.add(timer);
  }

  /**
   * Applique les conséquences avancées d'une explosion (bonus et éliminations sur J1 et tous les bots).
   */
  private applyExplosionConsequences(
    attackerId: string,
    affectedTiles: readonly GridCoordinate[],
    destroyedCrates: readonly GridCoordinate[],
  ): void {
    for (const crate of destroyedCrates) {
      this.maybeSpawnBonus(crate.x, crate.y);
    }

    if (
      this.p1Alive &&
      affectedTiles.some((t) => t.x === this.p1X && t.y === this.p1Y)
    ) {
      this.p1Alive = false;
      this.broadcast({
        event: "PLAYER_ELIMINATED",
        data: { playerId: "p1", x: this.p1X, y: this.p1Y, byPlayerId: attackerId },
      });
    }

    for (const bot of this.bots) {
      if (
        bot.alive &&
        affectedTiles.some((t) => t.x === bot.x && t.y === bot.y)
      ) {
        bot.alive = false;
        this.broadcast({
          event: "PLAYER_ELIMINATED",
          data: {
            playerId: bot.id,
            x: bot.x,
            y: bot.y,
            byPlayerId: attackerId,
          },
        });
      }
    }

    this.evaluateMatchOutcome(attackerId);
  }

  /**
   * Vérifie si la partie simulée est terminée et émet GAME_OVER.
   */
  private evaluateMatchOutcome(lastAttackerId: string): void {
    if (this.gameFinished) {
      return;
    }

    const aliveBots = this.bots.filter((b) => b.alive);

    if (!this.p1Alive) {
      if (aliveBots.length === 0) {
        this.finishMatch(null, "Élimination mutuelle dans l'arène !");
        return;
      }
      const winner =
        aliveBots.find((b) => b.id === lastAttackerId) ?? aliveBots[0];
      const reason =
        lastAttackerId === "p1"
          ? "Vous vous êtes fait piéger par votre propre bombe !"
          : `${winner.name} vous a éliminé !`;
      this.finishMatch(winner.id, reason);
      return;
    }

    if (aliveBots.length === 0) {
      this.finishMatch("p1", "Vous avez éliminé tous vos adversaires !");
    }
  }

  /**
   * Clôture la partie et stoppe les bots et minuteries en cours.
   */
  private finishMatch(winnerId: string | null, reason: string): void {
    this.gameFinished = true;
    this.stopBotSimulation();
    this.clearBombTimers();
    this.broadcast({
      event: "GAME_OVER",
      data: {
        winnerId,
        reason,
      },
    });
  }

  /**
   * Génère un nombre aléatoire sécurisé dans [0, 1[ via Web Crypto API.
   */
  private nextSecureRandom(): number {
    const array = new Uint32Array(1);
    if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(array);
    }
    return array[0] / 0x100000000;
  }

  /**
   * Fait éventuellement apparaître un bonus sur une caisse détruite.
   */
  private maybeSpawnBonus(x: number, y: number): void {
    if (this.nextSecureRandom() > this.bonusDropChance) {
      return;
    }
    this.bonusSequence += 1;
    const type = BONUS_ROTATION[(this.bonusSequence - 1) % BONUS_ROTATION.length];
    const bonusId = `mock-bonus-${this.bonusSequence}`;
    const bonus: SpawnedBonus = { bonusId, type, x, y };
    this.activeBonuses.set(`${x},${y}`, bonus);

    this.broadcast({
      event: "BONUS_SPAWNED",
      data: bonus,
    });
  }

  /**
   * Range le bonus du joueur dans son inventaire; les bots l'utilisent immédiatement.
   */
  private checkBonusPickup(playerId: string, x: number, y: number): void {
    const key = `${x},${y}`;
    const bonus = this.activeBonuses.get(key);
    if (!bonus) {
      return;
    }

    if (
      playerId === "p1" &&
      this.p1BonusInventory.length >= MAX_BONUS_SLOTS
    ) {
      return;
    }

    this.activeBonuses.delete(key);
    let slot: number | undefined;
    if (playerId === "p1") {
      this.p1BonusInventory.push(bonus.type);
      slot = this.p1BonusInventory.length;
    } else {
      this.applyBonusEffect(playerId, bonus.type);
    }

    this.broadcast({
      event: "BONUS_COLLECTED",
      data: {
        bonusId: bonus.bonusId,
        playerId,
        type: bonus.type,
        slot,
        x,
        y,
      },
    });
  }

  private activateBonus(slot: number): void {
    if (
      !Number.isInteger(slot) ||
      slot < 1 ||
      slot > this.p1BonusInventory.length
    ) {
      return;
    }

    const type = this.p1BonusInventory[slot - 1];
    if (!type) {
      return;
    }
    this.p1BonusInventory.splice(slot - 1, 1);
    this.applyBonusEffect("p1", type);
    this.broadcast({
      event: "BONUS_ACTIVATED",
      data: { playerId: "p1", slot, type },
    });
  }

  private applyBonusEffect(playerId: string, type: BonusType): void {
    if (playerId === "p1") {
      if (type === "BOMB_UP") {
        this.p1MaxBombs = Math.min(this.p1MaxBombs + 1, 5);
      } else if (type === "FIRE_UP") {
        this.p1BombRadius = Math.min(this.p1BombRadius + 1, 5);
      } else if (type === "SKULL") {
        this.p1BombRadius = Math.max(this.p1BombRadius - 1, 1);
      }
      return;
    }

    const bot = this.bots.find((b) => b.id === playerId);
    if (!bot) {
      return;
    }
    if (type === "BOMB_UP") {
      bot.maxBombs = Math.min(bot.maxBombs + 1, 5);
    } else if (type === "FIRE_UP") {
      bot.bombRadius = Math.min(bot.bombRadius + 1, 5);
    } else if (type === "SPEED_UP") {
      bot.speed = Math.min(bot.speed + 1, 3);
    } else if (type === "SKULL") {
      bot.bombRadius = Math.max(bot.bombRadius - 1, 1);
    }
  }

  /**
   * Calcule la propagation en croix d'une explosion en respectant murs (#) et caisses (B).
   * Détruit également les caisses touchées dans la carte locale simulée.
   */
  private computeExplosion(
    originX: number,
    originY: number,
    radius: number,
  ): { affectedTiles: GridCoordinate[]; destroyedCrates: GridCoordinate[] } {
    const affectedTiles: GridCoordinate[] = [{ x: originX, y: originY }];
    const destroyedCrates: GridCoordinate[] = [];

    for (const [dx, dy] of EXPLOSION_DIRECTIONS) {
      this.propagateDirection(
        originX,
        originY,
        dx,
        dy,
        radius,
        affectedTiles,
        destroyedCrates,
      );
    }

    return { affectedTiles, destroyedCrates };
  }

  /**
   * Propage le souffle d'explosion dans une direction donnée jusqu'au rayon ou un obstacle.
   */
  private propagateDirection(
    originX: number,
    originY: number,
    dx: number,
    dy: number,
    radius: number,
    affectedTiles: GridCoordinate[],
    destroyedCrates: GridCoordinate[],
  ): void {
    for (let step = 1; step <= radius; step += 1) {
      const checkX = originX + dx * step;
      const checkY = originY + dy * step;

      if (!this.mutableMap) {
        if (checkX >= 0 && checkY >= 0) {
          affectedTiles.push({ x: checkX, y: checkY });
        }
        continue;
      }

      const cell = this.mutableMap[checkY]?.[checkX];
      if (!cell || cell === "#") {
        break;
      }

      affectedTiles.push({ x: checkX, y: checkY });
      if (cell === "B") {
        this.mutableMap[checkY][checkX] = ".";
        destroyedCrates.push({ x: checkX, y: checkY });
        break;
      }
    }
  }

  /**
   * Simule la réponse du lobby lorsqu'un joueur rejoint la partie.
   *
   * @param payload Données d'entrée contenant le pseudo du joueur.
   */
  private handleJoinLobby(payload?: Record<string, unknown>): void {
    const rawName = payload?.playerName ?? payload?.name;
    this.p1Name =
      typeof rawName === "string" && rawName.length > 0 ? rawName : "Player1";
    this.p1Ready = !this.fullSimulation;

    if (typeof payload?.botCount === "number") {
      this.botCount = Math.min(3, Math.max(1, Math.floor(payload.botCount)));
      this.bots = this.createBotAgents();
    }

    this.emitLobbySnapshot();
  }

  /**
   * Simule le basculement d'état Prêt/Non prêt dans le lobby hors-ligne.
   */
  private handlePlayerReady(payload?: Record<string, unknown>): void {
    this.p1Ready =
      typeof payload?.ready === "boolean" ? payload.ready : !this.p1Ready;

    this.emitLobbySnapshot();
  }

  private emitLobbySnapshot(): void {
    const players = this.fullSimulation
      ? [
          { id: "p1", name: this.p1Name, ready: this.p1Ready },
          ...this.bots.map((b) => ({ id: b.id, name: b.name, ready: true })),
        ]
      : [{ id: "p1", name: this.p1Name, ready: true }];

    this.broadcast({
      event: "LOBBY_UPDATED",
      data: {
        lobbyId: "mock_room",
        status: this.fullSimulation && this.p1Ready ? "ready" : "waiting",
        players,
      },
    });
  }

  /**
   * Convertit la carte textuelle interne en matrice numérique compatible avec le protocole serveur.
   */
  private toNumericGrid(): number[][] | undefined {
    if (!this.mutableMap) {
      return undefined;
    }
    return this.mutableMap.map((row) =>
      row.map((cell) => {
        if (cell === "#") {
          return 1;
        }
        if (cell === "B") {
          return 2;
        }
        return 0;
      }),
    );
  }

  /**
   * Simule le lancement de partie depuis le lobby et diffuse l'état initial.
   */
  private handleStartGame(): void {
    this.clearBombTimers();
    this.activeBombs.clear();
    this.activeBonuses.clear();
    this.p1BonusInventory.length = 0;
    this.gameFinished = false;
    this.p1Alive = true;
    this.p1MaxBombs = 1;
    this.p1BombRadius = this.baseBombRadius;
    this.bombSequence = 0;
    this.bonusSequence = 0;
    this.botMoveCounter = 0;
    this.p1X = this.p1Start.x;
    this.p1Y = this.p1Start.y;
    this.bots = this.createBotAgents();

    const players: PlayerPositionUpdate[] = [
      { playerId: "p1", x: this.p1X, y: this.p1Y, direction: "DOWN" },
      ...this.bots.map((b) => ({
        playerId: b.id,
        x: b.x,
        y: b.y,
        direction: "DOWN" as Direction,
      })),
    ];

    this.broadcast({
      event: "GAME_STARTED",
      data: {
        lobbyId: "mock_room",
        players,
        grid: this.toNumericGrid(),
      },
    });
  }

  /**
   * Vérifie si une case cible est praticable (ni mur, ni caisse, ni bombe active en simulation complète).
   *
   * @param x Coordonnée X.
   * @param y Coordonnée Y.
   * @returns true si la case est libre.
   */
  private canMoveTo(x: number, y: number): boolean {
    if (this.fullSimulation && this.hasBombAt(x, y)) {
      return false;
    }
    if (!this.mutableMap) {
      return x >= 0 && y >= 0;
    }
    const row = this.mutableMap[y];
    if (!row) {
      return false;
    }
    return row[x] === ".";
  }

  /**
   * Injecte directement un déplacement simulé d'un joueur tiers (ex: Joueur 2).
   * Très utile pour les tests d'intégration hors-ligne et les scénarios Cypress.
   *
   * @param update Données de position à injecter.
   */
  public simulateRemoteMove(update: PlayerPositionUpdate): void {
    this.broadcast({
      event: "POSITION_UPDATED",
      data: update,
    });
  }

  /**
   * Démarre la simulation des bots IA en direct.
   * En mode complet, chaque bot analyse les dangers (BFS) pour fuir les bombes,
   * poser des bombes avec itinéraire de fuite garanti, ramasser les bonus et chasser les adversaires.
   *
   * @param intervalMs Intervalle entre deux actions de simulation en millisecondes.
   */
  public startBotSimulation(intervalMs: number = 1000): void {
    if (this.botTimer) {
      return;
    }

    const patrolMoves: Direction[] = ["LEFT", "UP", "RIGHT", "DOWN"];

    this.botTimer = setInterval(() => {
      if (!this.fullSimulation) {
        this.stepLegacyBotPatrol(patrolMoves);
        return;
      }

      if (this.gameFinished) {
        return;
      }

      for (const bot of this.bots) {
        if (bot.alive && !this.gameFinished) {
          this.stepSmartBot(bot);
        }
      }
    }, intervalMs);
  }

  private stepLegacyBotPatrol(patrolMoves: readonly Direction[]): void {
    const primaryBot = this.bots[0];
    if (!primaryBot) {
      return;
    }
    const dir = patrolMoves[this.botMoveCounter % patrolMoves.length];
    const [dx, dy] = DIRECTION_OFFSETS[dir];
    const nextX = primaryBot.x + dx;
    const nextY = primaryBot.y + dy;

    if (this.canMoveTo(nextX, nextY)) {
      primaryBot.x = nextX;
      primaryBot.y = nextY;
    }
    this.botMoveCounter += 1;

    this.simulateRemoteMove({
      playerId: primaryBot.id,
      x: primaryBot.x,
      y: primaryBot.y,
      direction: dir,
    });
  }

  private stepSmartBot(bot: BotAgent): void {
    if (!this.mutableMap) {
      return;
    }

    const enemies: GridCoordinate[] = [];
    if (this.p1Alive) {
      enemies.push({ x: this.p1X, y: this.p1Y });
    }
    for (const other of this.bots) {
      if (other.id !== bot.id && other.alive) {
        enemies.push({ x: other.x, y: other.y });
      }
    }

    const bombs = Array.from(this.activeBombs.values()).map((b) => ({
      x: b.x,
      y: b.y,
      radius: b.radius,
    }));
    const bonuses = Array.from(this.activeBonuses.values()).map((b) => ({
      x: b.x,
      y: b.y,
    }));

    const canDrop =
      this.countActiveBombsFor(bot.id) < bot.maxBombs &&
      !this.hasBombAt(bot.x, bot.y);

    const decision = decideBotAction(
      { x: bot.x, y: bot.y },
      bot.bombRadius,
      canDrop,
      { x: bot.lastX, y: bot.lastY },
      {
        map: this.mutableMap,
        bombs,
        bonuses,
        enemies,
      },
    );

    if (decision.placeBomb) {
      this.handlePlaceBomb(bot.id, bot.x, bot.y, bot.bombRadius);
      return;
    }

    if (decision.move) {
      const [dx, dy] = DIRECTION_OFFSETS[decision.move];
      const nextX = bot.x + dx;
      const nextY = bot.y + dy;
      if (this.canMoveTo(nextX, nextY)) {
        bot.lastX = bot.x;
        bot.lastY = bot.y;
        bot.x = nextX;
        bot.y = nextY;
        this.simulateRemoteMove({
          playerId: bot.id,
          x: bot.x,
          y: bot.y,
          direction: decision.move,
        });
        this.checkBonusPickup(bot.id, bot.x, bot.y);
      }
    }
  }

  /**
   * Arrête la simulation des bots.
   */
  public stopBotSimulation(): void {
    if (this.botTimer) {
      clearInterval(this.botTimer);
      this.botTimer = null;
    }
  }

  private clearBombTimers(): void {
    for (const timer of this.bombTimers) {
      clearTimeout(timer);
    }
    this.bombTimers.clear();
  }

  /**
   * Ferme et nettoie la simulation (bots, minuteries de bombes et écouteurs).
   */
  public disconnect(): void {
    this.stopBotSimulation();
    this.clearBombTimers();
    this.activeBombs.clear();
    this.activeBonuses.clear();
    this.p1BonusInventory.length = 0;
    this.listeners.length = 0;
  }
}
