// server/src/network/WebSocketServer.ts
import { WebSocketServer as WSServer, WebSocket } from "ws";
import { EventRouter } from "./EventRouter";

export class WebSocketServer {
  private wss: WSServer | null = null;
  private unsubscribeFromBroadcast: (() => void) | null = null;

  public start(port: number): void {
    this.wss = new WSServer({ port });
    this.unsubscribeFromBroadcast = EventRouter.subscribeToBroadcast(
      (message) => {
        const serializedMessage = JSON.stringify(message);
        this.wss?.clients.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(serializedMessage);
          }
        });
      },
    );

    console.log(`[WebSocket] Serveur démarré sur le port ${port}`);

    this.wss.on("connection", (ws: WebSocket) => {
      console.log("[WebSocket] Nouveau client connecté.");

      ws.on("message", (rawMessage: string) => {
        console.log(`[WebSocket] Reçu : ${rawMessage}`);

        const response = EventRouter.handleMessage(rawMessage.toString());

        if (response) {
          ws.send(JSON.stringify(response));
        }
      });

      ws.on("close", () => {
        console.log("[WebSocket] Client déconnecté.");
      });
    });
  }

  public stop(): void {
    this.unsubscribeFromBroadcast?.();
    this.unsubscribeFromBroadcast = null;

    if (this.wss) {
      this.wss.close();
      this.wss = null;
      console.log("[WebSocket] Serveur arrêté.");
    }
  }
}
