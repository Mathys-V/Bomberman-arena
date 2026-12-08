// server/src/network/EventRouter.ts
import { Grid } from '../engine/Grid';
import { Bomb, ExplosionTileResult } from '../entities/Bomb';

export interface ClientMessage {
  event: string;
  data: Record<string, unknown>;
}

export interface ServerMessage {
  event: string;
  data: Record<string, unknown>;
}

/**
 * Callback invoqué lorsqu'un événement asynchrone doit être diffusé à tous les clients.
 */
export type BroadcastCallback = (message: ServerMessage) => void;

/**
 * Options de routage permettant d'injecter la grille, le diffuseur réseau et le délai d'explosion.
 */
export interface HandleMessageOptions {
  grid?: Grid;
  onBroadcast?: BroadcastCallback;
  bombDelayMs?: number;
}

const DEFAULT_GRID_WIDTH = 15;
const DEFAULT_GRID_HEIGHT = 13;
const DEFAULT_BOMB_DELAY_MS = 3000;
const DEFAULT_BOMB_RADIUS = 2;

export class EventRouter {
  private static readonly defaultGrid: Grid = new Grid(
    DEFAULT_GRID_WIDTH,
    DEFAULT_GRID_HEIGHT
  );
  private static bombSequence = 0;

  /**
   * Analyse un message JSON brut et le route vers le gestionnaire métier approprié.
   *
   * @param rawMessage Chaîne JSON reçue d'un client WebSocket.
   * @param options Contexte optionnel (grille, callback de broadcast, délai des bombes).
   * @returns Message de réponse immédiat ou null.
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
          return EventRouter.handleJoinLobby(data);

        case 'PLAYER_MOVE':
          return EventRouter.handlePlayerMove(data);

        case 'PLACE_BOMB':
          return EventRouter.handlePlaceBomb(data, options);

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
        data: {
          code: 'INVALID_JSON',
          message: 'Le format du message JSON est invalide.'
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

  private static handleJoinLobby(data: Record<string, unknown>): ServerMessage {
    return {
      event: 'LOBBY_UPDATED',
      data: {
        lobbyId: EventRouter.readString(data.lobbyId, 'default_room'),
        status: 'waiting',
        players: [
          {
            id: EventRouter.readString(data.playerId, 'unknown'),
            name: EventRouter.readString(data.name, 'Player'),
            ready: true
          }
        ]
      }
    };
  }

  private static handlePlayerMove(data: Record<string, unknown>): ServerMessage {
    return {
      event: 'POSITION_UPDATED',
      data: {
        playerId: data.playerId,
        x: data.x,
        y: data.y,
        direction: data.direction
      }
    };
  }

  private static handlePlaceBomb(
    data: Record<string, unknown>,
    options: HandleMessageOptions
  ): ServerMessage {
    const x = EventRouter.readNumber(data.x, 0);
    const y = EventRouter.readNumber(data.y, 0);
    const playerId = EventRouter.readString(data.playerId, 'unknown');
    const radius = EventRouter.readNumber(data.radius, DEFAULT_BOMB_RADIUS);
    const grid = options.grid ?? EventRouter.defaultGrid;
    const delayMs = options.bombDelayMs ?? DEFAULT_BOMB_DELAY_MS;

    EventRouter.bombSequence += 1;
    const bombId = `bomb-${EventRouter.bombSequence}`;
    const bomb = new Bomb(x, y, playerId, radius);

    bomb.startTimer(delayMs, () => {
      const explosionMessage = EventRouter.buildExplosionMessage(bombId, bomb, grid);
      options.onBroadcast?.(explosionMessage);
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

  private static buildExplosionMessage(
    bombId: string,
    bomb: Bomb,
    grid: Grid
  ): ServerMessage {
    const results: ExplosionTileResult[] = bomb.explode(grid);
    const affectedTiles = results.map(({ x, y }) => ({ x, y }));
    const destroyedCrates = results
      .filter((tile) => tile.destroyedCrate)
      .map(({ x, y }) => ({ x, y }));

    return {
      event: 'BOMB_EXPLODED',
      data: {
        bombId,
        x: bomb.x,
        y: bomb.y,
        affectedTiles,
        destroyedCrates
      }
    };
  }
}