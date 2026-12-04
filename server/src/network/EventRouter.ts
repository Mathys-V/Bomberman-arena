// server/src/network/EventRouter.ts
import { Player } from '../engine/Player';
import { Grid } from '../engine/Grid';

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

const GRID_SIZE = 13;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;

const SPAWN_POINTS: readonly SpawnPoint[] = [
  { x: 0, y: 0 },
  { x: GRID_SIZE - 1, y: 0 },
  { x: 0, y: GRID_SIZE - 1 },
  { x: GRID_SIZE - 1, y: GRID_SIZE - 1 }
];

/**
 * Routeur central des événements réseau WebSocket.
 * Gère le lobby, la synchronisation de la grille 13x13 et la validation serveur des actions.
 */
export class EventRouter {
  private static readonly players: Map<string, Player> = new Map();
  private static readonly lobbyPlayers: Map<string, { name: string; ready: boolean }> = new Map();
  private static grid: Grid = new Grid(GRID_SIZE, GRID_SIZE);
  private static lobbyId = 'default_room';
  private static gameStatus: 'waiting' | 'playing' = 'waiting';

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
   * Réinitialise complètement l'état du lobby, des joueurs et de la grille.
   */
  public static reset(): void {
    this.players.clear();
    this.lobbyPlayers.clear();
    this.grid = new Grid(GRID_SIZE, GRID_SIZE);
    this.lobbyId = 'default_room';
    this.gameStatus = 'waiting';
  }

  /**
   * Parse et route un message JSON brut reçu depuis un client WebSocket.
   * @param rawMessage Chaîne JSON envoyée par le client.
   * @returns Message serveur à diffuser, ou null si aucune réponse n'est requise.
   */
  public static handleMessage(rawMessage: string): ServerMessage | null {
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
          return this.handlePlayerMove(data);
        case 'PLACE_BOMB':
          return this.handlePlaceBomb(data);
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
    const playerId = (data.playerId as string) || 'unknown';
    const playerName = (data.name as string) || 'Player';
    const requestedLobbyId = (data.lobbyId as string) || this.lobbyId;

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
    const playerId = (data.playerId as string) || 'unknown';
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
   * Valide et applique le déplacement d'un joueur avec collisions serveur.
   */
  private static handlePlayerMove(data: Record<string, unknown>): ServerMessage {
    const pId = (data.playerId as string) || 'unknown';
    const direction = data.direction as 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

    if (!this.players.has(pId)) {
      const startX = typeof data.x === 'number' ? data.x : 0;
      const startY = typeof data.y === 'number' ? data.y : 0;
      this.players.set(pId, new Player(startX, startY));
    }

    const player = this.players.get(pId)!;
    player.move(direction, this.grid);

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
   * Route la pose d'une bombe par un joueur.
   */
  private static handlePlaceBomb(data: Record<string, unknown>): ServerMessage {
    return {
      event: 'BOMB_PLACED',
      data: {
        playerId: data.playerId,
        x: data.x,
        y: data.y
      }
    };
  }
}