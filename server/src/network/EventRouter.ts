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

/** Coordonnées d'une case de la grille. */
interface TilePosition {
  x: number;
  y: number;
}

const GRID_SIZE = DEFAULT_GRID_SIZE;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const DEFAULT_BOMB_DELAY_MS = 3000;
const DEFAULT_BOMB_RADIUS = 2;

const SPAWN_POINTS: readonly SpawnPoint[] = [
  { x: 0, y: 0 },
  { x: GRID_SIZE - 1, y: 0 },
  { x: 0, y: GRID_SIZE - 1 },
  { x: GRID_SIZE - 1, y: GRID_SIZE - 1 }
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Routeur central des événements réseau WebSocket.
 * Gère le lobby, la synchronisation de la grille 13x13, les déplacements,
 * les explosions de bombes, les éliminations et la fin de partie.
 */
export class EventRouter {
  private static readonly players: Map<string, Player> = new Map();
  private static readonly lobbyPlayers: Map<string, { name: string; ready: boolean }> = new Map();
  private static readonly eliminatedPlayers = new Set<string>();
  private static grid: Grid = new Grid(GRID_SIZE, GRID_SIZE);
  private static bonusManager: BonusManager = new BonusManager();
  private static lobbyId = 'default_room';
  private static gameStatus: 'waiting' | 'playing' = 'waiting';
  private static bombSequence = 0;
  private static matchGeneration = 0;
  private static isGameOver = false;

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
   * Réinitialise complètement l'état du lobby, des joueurs, de la grille, des bonus, des bombes
   * et de la fin de partie. Les bombes encore en attente de la partie précédente sont ignorées.
   */
  public static reset(): void {
    this.players.clear();
    this.lobbyPlayers.clear();
    this.grid = new Grid(GRID_SIZE, GRID_SIZE);
    this.bonusManager = new BonusManager();
    this.lobbyId = 'default_room';
    this.gameStatus = 'waiting';
    this.bombSequence = 0;
    this.resetMatchState();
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
    let parsedMessage: unknown;
    try {
      parsedMessage = JSON.parse(rawMessage) as unknown;
    } catch {
      return {
        event: 'ERROR',
        data: { code: 'INVALID_JSON', message: 'Le format du message JSON est invalide.' }
      };
    }

    if (!isRecord(parsedMessage) || typeof parsedMessage.event !== 'string') {
      return {
        event: 'ERROR',
        data: {
          code: 'INVALID_MESSAGE',
          message: "Le message doit contenir un nom d'événement valide."
        }
      };
    }

    const message = parsedMessage as unknown as ClientMessage;
    const data = isRecord(message.data) ? message.data : {};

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
      default:
        return {
          event: 'ERROR',
          data: {
            code: 'UNKNOWN_EVENT',
            message: `L'événement ${message.event} n'est pas reconnu.`
          }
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
   * Réinitialise l'état propre à une manche (éliminations, fin de partie)
   * et invalide les bombes encore programmées de la manche précédente.
   */
  private static resetMatchState(): void {
    this.matchGeneration += 1;
    this.eliminatedPlayers.clear();
    this.isGameOver = false;
  }

  /**
   * Construit le message d'erreur renvoyé lorsqu'une action est tentée après la fin de partie.
   */
  private static gameOverError(): ServerMessage {
    return {
      event: 'ERROR',
      data: {
        code: 'GAME_OVER',
        message: 'La partie est terminée.'
      }
    };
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
   * Un JOIN_LOBBY reçu après GAME_OVER démarre une nouvelle partie (état réinitialisé).
   */
  private static handleJoinLobby(data: Record<string, unknown>): ServerMessage {
    if (this.isGameOver) {
      this.reset();
    }

    const playerId = this.readString(data.playerId, 'unknown');
    const playerName = this.readString(data.name, 'Player');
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
    this.gameStatus = 'playing';
    this.resetMatchState();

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
   * Valide et applique le déplacement d'un joueur avec collisions serveur et ramassage de bonus.
   * Refusé après GAME_OVER ; un joueur éliminé reste immobile et ne ramasse rien.
   */
  private static handlePlayerMove(
    data: Record<string, unknown>,
    options: HandleMessageOptions
  ): ServerMessage {
    if (this.isGameOver) {
      return this.gameOverError();
    }

    const pId = this.readString(data.playerId, 'unknown');
    const direction = data.direction as 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
    const grid = options.grid ?? this.grid;

    if (!this.players.has(pId)) {
      const startX = this.readNumber(data.x, 0);
      const startY = this.readNumber(data.y, 0);
      this.players.set(pId, new Player(startX, startY));
    }

    const player = this.players.get(pId)!;

    if (!this.eliminatedPlayers.has(pId)) {
      player.move(direction, grid);
      this.handleBonusPickup(pId, player, options);
    }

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
   * Vérifie si un bonus est présent sur la case du joueur, applique son effet et diffuse BONUS_COLLECTED.
   */
  private static handleBonusPickup(
    playerId: string,
    player: Player,
    options: HandleMessageOptions
  ): void {
    const manager = options.bonusManager ?? this.bonusManager;
    const collected = manager.collectAt(player.x, player.y);
    if (!collected) {
      return;
    }

    player.applyBonus(collected.type);
    options.onBroadcast?.({
      event: 'BONUS_COLLECTED',
      data: {
        bonusId: collected.bonusId,
        playerId,
        type: collected.type,
        x: collected.x,
        y: collected.y
      }
    });
  }

  /**
   * Instancie une bombe, programme son explosion asynchrone et retourne BOMB_PLACED.
   * La position connue du joueur côté serveur est utilisée en priorité ; `x`/`y`
   * envoyés par le client ne servent que si le joueur n'est pas encore enregistré.
   */
  private static handlePlaceBomb(
    data: Record<string, unknown>,
    options: HandleMessageOptions
  ): ServerMessage {
    if (this.isGameOver) {
      return this.gameOverError();
    }

    const playerId = this.readString(data.playerId, 'unknown');
    if (this.eliminatedPlayers.has(playerId)) {
      return {
        event: 'ERROR',
        data: {
          code: 'PLAYER_ELIMINATED',
          message: 'Un joueur éliminé ne peut pas poser de bombe.'
        }
      };
    }

    const knownPlayer = this.players.get(playerId);
    const x = knownPlayer ? knownPlayer.x : this.readNumber(data.x, 0);
    const y = knownPlayer ? knownPlayer.y : this.readNumber(data.y, 0);
    // La portée par défaut tient compte des bonus de portée ramassés par le joueur.
    const defaultRadius = knownPlayer ? knownPlayer.bombRadius : DEFAULT_BOMB_RADIUS;
    const radius = this.readNumber(data.radius, defaultRadius);
    const grid = options.grid ?? this.grid;
    const delayMs = options.bombDelayMs ?? DEFAULT_BOMB_DELAY_MS;

    this.bombSequence += 1;
    const bombId = `bomb-${this.bombSequence}`;
    const bomb = new Bomb(x, y, playerId, radius);
    const bombMatchGeneration = this.matchGeneration;

    bomb.startTimer(delayMs, () => {
      // Une bombe d'une partie terminée ou précédente ne doit pas affecter la nouvelle.
      if (this.isGameOver || bombMatchGeneration !== this.matchGeneration) {
        return;
      }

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
   * Exécute l'explosion de la bombe, diffuse BOMB_EXPLODED, fait apparaître d'éventuels bonus,
   * puis élimine les joueurs touchés et diffuse GAME_OVER si la partie est terminée.
   */
  private static handleExplosion(
    bombId: string,
    bomb: Bomb,
    grid: Grid,
    options: HandleMessageOptions
  ): void {
    const results: ExplosionTileResult[] = bomb.explode(grid);
    const affectedTiles = results.map(({ x, y }) => ({ x, y }));
    const destroyedCrates = results
      .filter((tile) => tile.destroyedCrate)
      .map(({ x, y }) => ({ x, y }));

    options.onBroadcast?.({
      event: 'BOMB_EXPLODED',
      data: {
        bombId,
        playerId: bomb.ownerId,
        x: bomb.x,
        y: bomb.y,
        affectedTiles,
        destroyedCrates
      }
    });

    this.spawnBonusesForCrates(destroyedCrates, options);

    const gameOverMessage = this.applyExplosionDamage(affectedTiles);
    if (gameOverMessage) {
      options.onBroadcast?.(gameOverMessage);
    }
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

  /**
   * Élimine les joueurs présents sur les cases touchées et détermine la fin de partie.
   * @param affectedTiles Cases touchées par l'explosion.
   * @returns Message GAME_OVER s'il reste au plus un survivant, sinon null.
   */
  private static applyExplosionDamage(
    affectedTiles: readonly TilePosition[]
  ): ServerMessage | null {
    const affectedCoordinates = new Set(
      affectedTiles.map(({ x, y }) => `${x},${y}`)
    );

    for (const [playerId, player] of this.players) {
      if (
        !this.eliminatedPlayers.has(playerId) &&
        affectedCoordinates.has(`${player.x},${player.y}`)
      ) {
        this.eliminatedPlayers.add(playerId);
      }
    }

    if (this.eliminatedPlayers.size === 0) {
      return null;
    }

    const survivingPlayers = [...this.players.keys()].filter(
      (playerId) => !this.eliminatedPlayers.has(playerId)
    );
    if (survivingPlayers.length > 1) {
      return null;
    }

    this.isGameOver = true;
    const winnerId = survivingPlayers[0] ?? null;
    return {
      event: 'GAME_OVER',
      data: {
        winnerId,
        reason: winnerId === null ? 'draw' : 'last_player_standing'
      }
    };
  }
}
