// src/network/EventRouter.ts
import { Bomb } from "../entities/Bomb";
import { Player } from "../engine/Player";
import { Grid } from "../engine/Grid";

export interface ServerMessage {
  event: string;
  data: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class EventRouter {
  private static readonly players: Map<string, Player> = new Map();
  private static readonly eliminatedPlayers = new Set<string>();
  private static grid: Grid = new Grid(13, 13); // Dimension corrigée en 13x13
  private static readonly broadcastListeners = new Set<
    (message: ServerMessage) => void
  >();
  private static readonly bombFuseInMs = 3000;
  private static matchGeneration = 0;
  private static isGameOver = false;

  public static setGrid(customGrid: Grid): void {
    this.grid = customGrid;
  }

  public static resetForNewMatch(customGrid?: Grid): void {
    this.matchGeneration += 1;
    this.players.clear();
    this.eliminatedPlayers.clear();
    this.isGameOver = false;
    this.grid = customGrid ?? new Grid(this.grid.width, this.grid.height);
  }

  public static subscribeToBroadcast(
    listener: (message: ServerMessage) => void,
  ): () => void {
    this.broadcastListeners.add(listener);
    return () => this.broadcastListeners.delete(listener);
  }

  public static handleMessage(rawMessage: string): ServerMessage | null {
    let parsedMessage: unknown;
    try {
      parsedMessage = JSON.parse(rawMessage) as unknown;
    } catch {
      return {
        event: "ERROR",
        data: {
          code: "INVALID_JSON",
          message: "Le format du message JSON est invalide.",
        },
      };
    }

    if (!isRecord(parsedMessage) || typeof parsedMessage.event !== "string") {
      return {
        event: "ERROR",
        data: {
          code: "INVALID_MESSAGE",
          message: "Le message doit contenir un nom d'événement valide.",
        },
      };
    }

    const data = isRecord(parsedMessage.data) ? parsedMessage.data : {};

    switch (parsedMessage.event) {
      case "JOIN_LOBBY": {
        if (this.isGameOver) {
          this.resetForNewMatch();
        }

        const playerId = (data.playerId as string) || "unknown";
        this.players.set(playerId, new Player(1, 3));

        return {
          event: "LOBBY_UPDATED",
          data: {
            lobbyId: (data.lobbyId as string) || "default_room",
            status: "waiting",
            players: [
              {
                id: playerId,
                name: (data.name as string) || "Player",
                ready: true,
              },
            ],
          },
        };
      }

      case "PLAYER_MOVE": {
        if (this.isGameOver) {
          return {
            event: "ERROR",
            data: {
              code: "GAME_OVER",
              message: "La partie est terminée.",
            },
          };
        }

        const pId = (data.playerId as string) || "unknown";
        const direction = data.direction as "UP" | "DOWN" | "LEFT" | "RIGHT";

        if (!this.players.has(pId)) {
          const startX = typeof data.x === "number" ? data.x : 0;
          const startY = typeof data.y === "number" ? data.y : 0;
          this.players.set(pId, new Player(startX, startY));
        }

        const player = this.players.get(pId)!;

        if (!this.eliminatedPlayers.has(pId)) {
          player.move(direction, this.grid);
        }

        return {
          event: "POSITION_UPDATED",
          data: {
            playerId: pId,
            x: player.x,
            y: player.y,
            direction: direction,
          },
        };
      }

      case "PLACE_BOMB": {
        if (this.isGameOver) {
          return {
            event: "ERROR",
            data: {
              code: "GAME_OVER",
              message: "La partie est terminée.",
            },
          };
        }

        const playerId =
          typeof data.playerId === "string" ? data.playerId : "unknown";
        if (this.eliminatedPlayers.has(playerId)) {
          return {
            event: "ERROR",
            data: {
              code: "PLAYER_ELIMINATED",
              message: "Un joueur éliminé ne peut pas poser de bombe.",
            },
          };
        }

        let player = this.players.get(playerId);

        if (!player) {
          if (typeof data.x !== "number" || typeof data.y !== "number") {
            return {
              event: "ERROR",
              data: {
                code: "INVALID_BOMB_POSITION",
                message:
                  "La position du joueur est nécessaire pour poser une bombe.",
              },
            };
          }

          player = new Player(data.x, data.y);
          this.players.set(playerId, player);
        }

        const bomb = new Bomb(player.x, player.y, playerId);
        const bombMatchGeneration = this.matchGeneration;
        bomb.startTimer(this.bombFuseInMs, () => {
          if (this.isGameOver || bombMatchGeneration !== this.matchGeneration) {
            return;
          }

          const explosion = bomb.explode(this.grid);
          const affectedTiles = explosion.map(({ x, y }) => ({ x, y }));
          const destroyedCrates = explosion
            .filter(({ destroyedCrate }) => destroyedCrate)
            .map(({ x, y }) => ({ x, y }));

          this.broadcast({
            event: "BOMB_EXPLODED",
            data: {
              playerId,
              x: bomb.x,
              y: bomb.y,
              affectedTiles,
              destroyedCrates,
            },
          });

          this.applyExplosionDamage(affectedTiles);
        });

        return {
          event: "BOMB_PLACED",
          data: {
            playerId,
            x: bomb.x,
            y: bomb.y,
          },
        };
      }

      default: {
        return {
          event: "ERROR",
          data: {
            code: "UNKNOWN_EVENT",
            message: `L'événement ${parsedMessage.event} n'est pas reconnu.`,
          },
        };
      }
    }
  }

  private static broadcast(message: ServerMessage): void {
    for (const listener of this.broadcastListeners) {
      listener(message);
    }
  }

  private static applyExplosionDamage(
    affectedTiles: readonly { x: number; y: number }[],
  ): void {
    const affectedCoordinates = new Set(
      affectedTiles.map(({ x, y }) => `${x},${y}`),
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
      return;
    }

    const survivingPlayers = [...this.players.keys()].filter(
      (playerId) => !this.eliminatedPlayers.has(playerId),
    );
    if (survivingPlayers.length > 1) {
      return;
    }

    this.isGameOver = true;
    const winnerId = survivingPlayers[0] ?? null;
    this.broadcast({
      event: "GAME_OVER",
      data: {
        winnerId,
        reason: winnerId === null ? "draw" : "last_player_standing",
      },
    });
  }
}
