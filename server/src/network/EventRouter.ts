// server/src/network/EventRouter.ts
import { Player } from '../engine/Player';
import { DEFAULT_GRID_SIZE, Grid } from '../engine/Grid';
import { Bomb, ExplosionTileResult } from '../entities/Bomb';
import { BonusItem, BonusManager } from '../entities/Bonus';

/** Message JSON envoyé par un client WebSocket. */
export interface ClientMessage {
  event: string;
  data: Record<string, unknown>;
}

/** Message JSON renvoyé et diffusé par le serveur WebSocket. */
export interface ServerMessage {
  event: string;
  data: Record<string, unknown>;
}

/** Callback invoqué lorsqu'un événement asynchrone doit être diffusé à tous les clients. */
export type BroadcastCallback = (message: ServerMessage) => void;

/** Options de routage permettant d'injecter la grille, les bonus, le diffuseur réseau et le délai d'explosion. */
export interface HandleMessageOptions {
  grid?: Grid;
  bonusManager?: BonusManager;
  onBroadcast?: BroadcastCallback;
  bombDelayMs?: number;
}

/** Représentation d'un joueur dans le lobby et dans l'état de partie. */
export interface LobbyPlayer {
  id: string;
  name: string;
  ready: boolean;
  x: number;
  y: number;
}

/** Coordonnées de spawn garanties libres aux 4 coins de la grille 13x13. */
interface SpawnPoint {
  x: number;
  y: number;
}

const GRID_SIZE = DEFAULT_GRID_SIZE;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const MAX_BONUS_SLOTS = 9;
const DEFAULT_BOMB_DELAY_MS = 3000;
const DEFAULT_BOMB_RADIUS = 2;

const SPAWN_POINTS: readonly SpawnPoint[] = [
  { x: 0, y: 0 },
  { x: GRID_SIZE - 1, y: 0 },
  { x: 0, y: GRID_SIZE - 1 },
  { x: GRID_SIZE - 1, y: GRID_SIZE - 1 }
];

/**
 * Routeur central des événements réseau WebSocket.
 * Gère le lobby, la synchronisation de la grille 13x13, les déplacements et les explosions de bombes.
 */
export class EventRouter {
  private static readonly players: Map<string, Player> = new Map();
  private static readonly lobbyPlayers: Map<string, { name: string; ready: boolean }> = new Map();
  private static grid: Grid = new Grid(GRID_SIZE, GRID_SIZE);
  private static bonusManager: BonusManager = new BonusManager();
  private static lobbyId = 'default_room';
  private static gameStatus: 'waiting' | 'playing' | 'finished' = 'waiting';
  private static bombSequence = 0;
  private static readonly activeBombs: Map<string, Bomb> = new Map();
  private static readonly bonusInventories: Map<string, BonusItem['type'][]> = new Map();

  /**
   * Injecte une grille personnalisée (utile pour les tests unitaires et d'intégration).
   * @param customGrid Instance de grille à utiliser.
   */
  public static setGrid(customGrid: Grid): void {
    this.grid = customGrid;
  }

  /**
   * Retourne la grille active côté serveur.
   * @returns Instance courante de la grille 13x13.
   */
  public static getGrid(): Grid {
    return this.grid;
  }

  /**
   * Injecte un gestionnaire de bonus personnalisé (utile pour les tests déterministes).
   * @param customBonusManager Instance de BonusManager à utiliser.
   */
  public static setBonusManager(customBonusManager: BonusManager): void {
    this.bonusManager = customBonusManager;
  }

  /**
   * Retourne le gestionnaire de bonus actif côté serveur.
   */
  public static getBonusManager(): BonusManager {
    return this.bonusManager;
  }

  /**
   * Retourne le statut courant de la partie (`waiting`, `playing` ou `finished`).
   */
  public static getGameStatus(): 'waiting' | 'playing' | 'finished' {
    return this.gameStatus;
  }

  /**
   * Réinitialise complètement l'état du lobby, des joueurs, de la grille, des bonus et des bombes.
   */
  public static reset(): void {
    this.players.clear();
    this.lobbyPlayers.clear();
    this.grid = new Grid(GRID_SIZE, GRID_SIZE);
    this.bonusManager = new BonusManager();
    this.lobbyId = 'default_room';
    this.gameStatus = 'waiting';
    this.bombSequence = 0;
    this.activeBombs.clear();
    this.bonusInventories.clear();
  }

  /**
   * Parse et route un message JSON brut reçu depuis un client WebSocket.
   * @param rawMessage Chaîne JSON envoyée par le client.
   * @param options Contexte optionnel (grille, callback de broadcast, délai des bombes).
   * @returns Message serveur à diffuser, ou null si aucune réponse n'est requise.
   */
  public static handleMessage(
    rawMessage: string,
    options: HandleMessageOptions = {}
  ): ServerMessage | null {
    try {
      const message: ClientMessage = JSON.parse(rawMessage);
      const data = message.data || {};

      switch (message.event) {
        case 'JOIN_LOBBY':
          return this.handleJoinLobby(data);
        case 'PLAYER_READY':
          return this.handlePlayerReady(data);
        case 'START_GAME':
          return this.handleStartGame();
        case 'GET_GRID':
          return this.handleGetGrid();
        case 'PLAYER_MOVE':
          return this.handlePlayerMove(data, options);
        case 'PLACE_BOMB':
          return this.handlePlaceBomb(data, options);
        case 'USE_BONUS':
          return this.handleUseBonus(data);
        default:
          return {
            event: 'ERROR',
            data: {
              code: 'UNKNOWN_EVENT',
              message: `L'événement ${message.event} n'est pas reconnu.`
            }
          };
      }
    } catch {
      return {
        event: 'ERROR',
        data: { code: 'INVALID_JSON', message: 'Le format du message JSON est invalide.' }
      };
    }
  }

  private static readString(value: unknown, fallback: string): string {
    return typeof value === 'string' && value.length > 0 ? value : fallback;
  }

  private static readNumber(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  /**
   * Construit la liste sérialisable de tous les joueurs présents dans le lobby.
   */
  private static buildPlayersList(): LobbyPlayer[] {
    const list: LobbyPlayer[] = [];
    this.lobbyPlayers.forEach((meta, id) => {
      const player = this.players.get(id);
      list.push({
        id,
        name: meta.name,
        ready: meta.ready,
        x: player ? player.x : 0,
        y: player ? player.y : 0
      });
    });
    return list;
  }

  /**
   * Ajoute ou met à jour un joueur dans le lobby (2 à 4 joueurs).
   */
  private static handleJoinLobby(data: Record<string, unknown>): ServerMessage {
    const playerId = this.readString(data.playerId, 'unknown');
    const playerName = this.readString(data.name ?? data.playerName, 'Player');
    const requestedLobbyId = this.readString(data.lobbyId, this.lobbyId);

    if (!this.lobbyPlayers.has(playerId) && this.lobbyPlayers.size >= MAX_PLAYERS) {
      return {
        event: 'ERROR',
        data: {
          code: 'LOBBY_FULL',
          message: `Le lobby est complet (${MAX_PLAYERS} joueurs maximum).`
        }
      };
    }

    this.lobbyId = requestedLobbyId;

    if (!this.lobbyPlayers.has(playerId)) {
      const spawn = SPAWN_POINTS[this.lobbyPlayers.size];
      this.players.set(playerId, new Player(spawn.x, spawn.y));
    }

    const ready = typeof data.ready === 'boolean' ? data.ready : false;
    this.lobbyPlayers.set(playerId, { name: playerName, ready });

    return {
      event: 'LOBBY_UPDATED',
      data: {
        lobbyId: this.lobbyId,
        status: this.gameStatus,
        players: this.buildPlayersList()
      }
    };
  }

  /**
   * Met à jour le statut prêt (ready) d'un joueur connecté au lobby.
   */
  private static handlePlayerReady(data: Record<string, unknown>): ServerMessage {
    const playerId = this.readString(data.playerId, 'unknown');
    const existing = this.lobbyPlayers.get(playerId);

    if (!existing) {
      return {
        event: 'ERROR',
        data: {
          code: 'PLAYER_NOT_FOUND',
          message: `Le joueur ${playerId} n'est pas présent dans le lobby.`
        }
      };
    }

    existing.ready = typeof data.ready === 'boolean' ? data.ready : !existing.ready;

    return {
      event: 'LOBBY_UPDATED',
      data: {
        lobbyId: this.lobbyId,
        status: this.gameStatus,
        players: this.buildPlayersList()
      }
    };
  }

  /**
   * Démarre la partie si au moins 2 joueurs sont présents et tous prêts,
   * puis diffuse la grille 13x13 générée par le serveur.
   */
  private static handleStartGame(): ServerMessage {
    const playersList = this.buildPlayersList();

    if (playersList.length < MIN_PLAYERS) {
      return {
        event: 'ERROR',
        data: {
          code: 'NOT_ENOUGH_PLAYERS',
          message: `Il faut au moins ${MIN_PLAYERS} joueurs pour lancer la partie.`
        }
      };
    }

    const allReady = playersList.every((player) => player.ready);
    if (!allReady) {
      return {
        event: 'ERROR',
        data: {
          code: 'PLAYERS_NOT_READY',
          message: 'Tous les joueurs doivent être prêts avant le lancement.'
        }
      };
    }

    this.grid = new Grid(GRID_SIZE, GRID_SIZE);
    this.bonusManager.clear();
    this.activeBombs.clear();
    this.bonusInventories.clear();
    this.gameStatus = 'playing';

    let index = 0;
    this.lobbyPlayers.forEach((_, id) => {
      const spawn = SPAWN_POINTS[index];
      this.players.set(id, new Player(spawn.x, spawn.y));
      index += 1;
    });

    return {
      event: 'GAME_STATE',
      data: {
        lobbyId: this.lobbyId,
        status: this.gameStatus,
        width: this.grid.width,
        height: this.grid.height,
        grid: this.grid.getLayout(),
        players: this.buildPlayersList()
      }
    };
  }

  /**
   * Diffuse l'état courant de la grille 13x13 serveur.
   */
  private static handleGetGrid(): ServerMessage {
    return {
      event: 'GRID_UPDATED',
      data: {
        width: this.grid.width,
        height: this.grid.height,
        grid: this.grid.getLayout()
      }
    };
  }

  /**
   * Vérifie que la partie n'est pas terminée et que le joueur est toujours en vie.
   */
  private static validatePlayerCanAct(playerId: string): ServerMessage | null {
    if (this.gameStatus === 'finished') {
      return {
        event: 'ERROR',
        data: {
          code: 'GAME_FINISHED',
          message: 'La partie est terminée.'
        }
      };
    }

    const player = this.players.get(playerId);
    if (player && !player.isAlive) {
      return {
        event: 'ERROR',
        data: {
          code: 'PLAYER_ELIMINATED',
          message: `Le joueur ${playerId} est éliminé.`
        }
      };
    }

    return null;
  }

  /**
   * Valide et applique le déplacement d'un joueur avec collisions serveur et ramassage de bonus.
   */
  private static handlePlayerMove(
    data: Record<string, unknown>,
    options: HandleMessageOptions
  ): ServerMessage {
    const pId = this.readString(data.playerId, 'unknown');
    const blocked = this.validatePlayerCanAct(pId);
    if (blocked) {
      return blocked;
    }

    const direction = data.direction as 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
    const grid = options.grid ?? this.grid;

    if (!this.players.has(pId)) {
      const startX = this.readNumber(data.x, 0);
      const startY = this.readNumber(data.y, 0);
      this.players.set(pId, new Player(startX, startY));
    }

    const player = this.players.get(pId)!;
    player.move(direction, grid);
    this.handleBonusPickup(pId, player, options);

    return {
      event: 'POSITION_UPDATED',
      data: {
        playerId: pId,
        x: player.x,
        y: player.y,
        direction
      }
    };
  }

  /**
   * Range le bonus ramassé dans l'inventaire du joueur sans appliquer son effet.
   */
  private static handleBonusPickup(
    playerId: string,
    player: Player,
    options: HandleMessageOptions
  ): void {
    const manager = options.bonusManager ?? this.bonusManager;
    const inventory = this.bonusInventories.get(playerId) ?? [];
    if (inventory.length >= MAX_BONUS_SLOTS) {
      return;
    }

    const available = manager.getAt(player.x, player.y);
    if (!available) {
      return;
    }
    const collected = manager.collectAt(player.x, player.y);
    if (!collected) {
      return;
    }

    inventory.push(collected.type);
    this.bonusInventories.set(playerId, inventory);
    options.onBroadcast?.({
      event: 'BONUS_COLLECTED',
      data: {
        bonusId: collected.bonusId,
        playerId,
        type: collected.type,
        slot: inventory.length,
        x: collected.x,
        y: collected.y
      }
    });
  }

  /**
   * Consomme le bonus demandé et applique son effet au joueur propriétaire.
   */
  private static handleUseBonus(data: Record<string, unknown>): ServerMessage {
    const playerId = this.readString(data.playerId, 'unknown');
    const slot = this.readNumber(data.slot, 0);
    const inventory = this.bonusInventories.get(playerId);
    const player = this.players.get(playerId);

    if (
      !player ||
      !inventory ||
      !Number.isInteger(slot) ||
      slot < 1 ||
      slot > inventory.length
    ) {
      return {
        event: 'ERROR',
        data: {
          code: 'BONUS_NOT_AVAILABLE',
          message: 'Aucun bonus disponible sur cette touche.',
          playerId,
          slot
        }
      };
    }

    const type = inventory[slot - 1];
    if (!type) {
      return {
        event: 'ERROR',
        data: {
          code: 'BONUS_NOT_AVAILABLE',
          message: 'Aucun bonus disponible sur cette touche.',
          playerId,
          slot
        }
      };
    }
    inventory.splice(slot - 1, 1);
    player.applyBonus(type);

    return {
      event: 'BONUS_ACTIVATED',
      data: { playerId, slot, type }
    };
  }

  /**
   * Instancie une bombe, programme son explosion asynchrone et retourne BOMB_PLACED.
   */
  private static handlePlaceBomb(
    data: Record<string, unknown>,
    options: HandleMessageOptions
  ): ServerMessage {
    const playerId = this.readString(data.playerId, 'unknown');
    const blocked = this.validatePlayerCanAct(playerId);
    if (blocked) {
      return blocked;
    }

    const player = this.players.get(playerId);
    const x = this.readNumber(data.x, player ? player.x : 0);
    const y = this.readNumber(data.y, player ? player.y : 0);
    const defaultRadius = player ? player.bombRadius : DEFAULT_BOMB_RADIUS;
    const radius = this.readNumber(data.radius, defaultRadius);
    const grid = options.grid ?? this.grid;
    const delayMs = options.bombDelayMs ?? DEFAULT_BOMB_DELAY_MS;

    if (player) {
      let activeCount = 0;
      for (const activeBomb of this.activeBombs.values()) {
        if (activeBomb.ownerId === playerId) {
          activeCount += 1;
        }
      }
      if (activeCount >= player.maxBombs) {
        return {
          event: 'ERROR',
          data: {
            code: 'BOMB_LIMIT_REACHED',
            message: `Limite de ${player.maxBombs} bombe(s) active(s) atteinte.`,
            playerId
          }
        };
      }
    }

    this.bombSequence += 1;
    const bombId = `bomb-${this.bombSequence}`;
    const bomb = new Bomb(x, y, playerId, radius);
    this.activeBombs.set(bombId, bomb);

    bomb.startTimer(delayMs, () => {
      this.handleExplosion(bombId, bomb, grid, options);
    });

    return {
      event: 'BOMB_PLACED',
      data: {
        bombId,
        playerId,
        x,
        y,
        radius
      }
    };
  }

  /**
   * Exécute l'explosion de la bombe, diffuse BOMB_EXPLODED et fait apparaître d'éventuels bonus.
   */
  private static handleExplosion(
    bombId: string,
    bomb: Bomb,
    grid: Grid,
    options: HandleMessageOptions
  ): void {
    this.activeBombs.delete(bombId);
    const results: ExplosionTileResult[] = bomb.explode(grid);
    const affectedTiles = results.map(({ x, y }) => ({ x, y }));
    const destroyedCrates = results
      .filter((tile) => tile.destroyedCrate)
      .map(({ x, y }) => ({ x, y }));

    options.onBroadcast?.({
      event: 'BOMB_EXPLODED',
      data: {
        bombId,
        x: bomb.x,
        y: bomb.y,
        affectedTiles,
        destroyedCrates
      }
    });

    this.spawnBonusesForCrates(destroyedCrates, options);
    this.processExplosionDamage(affectedTiles, bomb.ownerId, options);
  }

  /**
   * Détecte les joueurs présents sur les cases soufflées, les élimine et vérifie la fin de partie.
   */
  private static processExplosionDamage(
    affectedTiles: ReadonlyArray<{ x: number; y: number }>,
    ownerId: string,
    options: HandleMessageOptions
  ): void {
    const affectedCoords = new Set(affectedTiles.map((tile) => `${tile.x},${tile.y}`));
    let hasEliminations = false;

    this.players.forEach((player, playerId) => {
      if (player.isAlive && affectedCoords.has(`${player.x},${player.y}`)) {
        player.eliminate();
        hasEliminations = true;
        options.onBroadcast?.({
          event: 'PLAYER_ELIMINATED',
          data: {
            playerId,
            x: player.x,
            y: player.y,
            byPlayerId: ownerId
          }
        });
      }
    });

    if (hasEliminations) {
      this.checkGameOver(options);
    }
  }

  /**
   * Retourne les identifiants des joueurs encore en vie dans la partie.
   */
  private static getAlivePlayerIds(): string[] {
    const aliveIds: string[] = [];
    this.players.forEach((player, id) => {
      if (player.isAlive) {
        aliveIds.push(id);
      }
    });
    return aliveIds;
  }

  /**
   * Vérifie les conditions de fin de partie (1 seul survivant ou match nul) et diffuse GAME_OVER.
   */
  private static checkGameOver(options: HandleMessageOptions): void {
    if (this.gameStatus === 'finished') {
      return;
    }

    const aliveIds = this.getAlivePlayerIds();
    if (aliveIds.length > 1) {
      return;
    }

    this.gameStatus = 'finished';
    const winnerId = aliveIds.length === 1 ? aliveIds[0] : null;
    const reason = winnerId ? 'LAST_SURVIVOR' : 'DRAW';

    options.onBroadcast?.({
      event: 'GAME_OVER',
      data: {
        winnerId,
        reason
      }
    });
  }

  /**
   * Tente de faire apparaître un bonus sur chaque caisse détruite et diffuse BONUS_SPAWNED.
   */
  private static spawnBonusesForCrates(
    destroyedCrates: ReadonlyArray<{ x: number; y: number }>,
    options: HandleMessageOptions
  ): void {
    const manager = options.bonusManager ?? this.bonusManager;

    for (const crate of destroyedCrates) {
      const spawned: BonusItem | null = manager.trySpawnAt(crate.x, crate.y);
      if (spawned) {
        options.onBroadcast?.({
          event: 'BONUS_SPAWNED',
          data: {
            bonusId: spawned.bonusId,
            type: spawned.type,
            x: spawned.x,
            y: spawned.y
          }
        });
      }
    }
  }
}
