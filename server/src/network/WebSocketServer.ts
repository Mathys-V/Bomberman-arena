// server/src/network/WebSocketServer.ts
import { WebSocketServer as WSServer, WebSocket } from 'ws';
import { EventRouter, ServerMessage } from './EventRouter';
import { DEFAULT_GRID_SIZE, Grid } from '../engine/Grid';

const DEFAULT_BOMB_DELAY_MS = 3000;

/**
 * Wrapper orienté objet autour du serveur WebSocket `ws` gérant le routage et le broadcast global.
 */
export class WebSocketServer {
  private wss: WSServer | null = null;
  private readonly grid: Grid;
  private readonly bombDelayMs: number;

  /**
   * Crée une instance du serveur WebSocket avec sa grille de jeu et son délai d'explosion.
   *
   * @param grid Grille de jeu utilisée par le serveur (défaut : 13x13).
   * @param bombDelayMs Délai avant explosion des bombes en ms (défaut : 3000).
   */
  constructor(
    grid: Grid = new Grid(DEFAULT_GRID_SIZE, DEFAULT_GRID_SIZE),
    bombDelayMs: number = DEFAULT_BOMB_DELAY_MS
  ) {
    this.grid = grid;
    this.bombDelayMs = bombDelayMs;
  }

  /**
   * Diffuse un message JSON à tous les clients WebSocket ouverts.
   *
   * @param message Message serveur à diffuser.
   */
  public broadcast(message: ServerMessage): void {
    if (!this.wss) {
      return;
    }

    const serialized = JSON.stringify(message);
    this.wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    });
  }

  /**
   * Démarre l'écoute WebSocket sur le port indiqué et connecte les messages à `EventRouter`.
   *
   * @param port Port TCP d'écoute du serveur WebSocket.
   */
  public start(port: number): void {
    this.wss = new WSServer({ port });

    console.log(`[WebSocket] Serveur démarré sur le port ${port}`);

    this.wss.on('connection', (ws: WebSocket) => {
      console.log('[WebSocket] Nouveau client connecté.');

      ws.on('message', (rawMessage: string) => {
        console.log(`[WebSocket] Reçu : ${rawMessage}`);

        const response = EventRouter.handleMessage(rawMessage.toString(), {
          grid: this.grid,
          onBroadcast: (message) => this.broadcast(message),
          bombDelayMs: this.bombDelayMs
        });

        if (response) {
          if (response.event === 'ERROR') {
            ws.send(JSON.stringify(response));
          } else {
            this.broadcast(response);
          }
        }
      });

      ws.on('close', () => {
        console.log('[WebSocket] Client déconnecté.');
      });
    });
  }

  /**
   * Arrête proprement le serveur WebSocket s'il est démarré.
   */
  public stop(): void {
    if (this.wss) {
      this.wss.close();
      console.log('[WebSocket] Serveur arrêté.');
    }
  }
}