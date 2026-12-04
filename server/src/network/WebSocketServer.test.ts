import { WebSocketServer } from "./WebSocketServer";
import WebSocket from "ws";

describe("WebSocketServer Wrapper", () => {
  const PORT = 8092;
  let wsServer: WebSocketServer;

  beforeEach(() => {
    wsServer = new WebSocketServer();
  });

  afterEach(() => {
    wsServer.stop();
  });

  it("devrait démarrer le serveur, router un message et s arrêter proprement", (done) => {
    wsServer.start(PORT);

    const client = new WebSocket(`ws://localhost:${PORT}`);

    client.on("open", () => {
      client.send(
        JSON.stringify({
          event: "PLAYER_MOVE",
          data: { direction: "UP", playerId: "test_p1" },
        }),
      );
    });

    client.on("message", (messageData) => {
      const response = JSON.parse(messageData.toString());
      expect(response.event).toBe("POSITION_UPDATED");
      expect(response.data.direction).toBe("UP");

      client.close();
    });

    client.on("close", () => {
      // Attendre un court délai pour que le serveur traite la fermeture côté socket
      setTimeout(() => {
        done();
      }, 50);
    });
  });

  it("diffuse BOMB_EXPLODED à tous les clients connectés", (done) => {
    wsServer.start(PORT);

    const clients = [
      new WebSocket(`ws://localhost:${PORT}`),
      new WebSocket(`ws://localhost:${PORT}`),
    ];
    let openClients = 0;
    let explodedMessages = 0;
    let closedClients = 0;
    let closingClients = false;

    for (const client of clients) {
      client.on("open", () => {
        openClients += 1;
        if (openClients === clients.length) {
          clients[0].send(
            JSON.stringify({
              event: "PLACE_BOMB",
              data: { playerId: "broadcast-test-player", x: 0, y: 0 },
            }),
          );
        }
      });

      client.on("message", (messageData) => {
        const response = JSON.parse(messageData.toString());
        if (response.event === "BOMB_EXPLODED") {
          expect(response.data.affectedTiles).toContainEqual({ x: 0, y: 0 });
          expect(response.data.destroyedCrates).toBeInstanceOf(Array);
          explodedMessages += 1;

          if (explodedMessages === clients.length) {
            closingClients = true;
            clients.forEach((connectedClient) => connectedClient.close());
          }
        }
      });

      client.on("close", () => {
        if (closingClients) {
          closedClients += 1;
          if (closedClients === clients.length) {
            setTimeout(done, 50);
          }
        }
      });

      client.on("error", done);
    }
  }, 10000);

  it("ne devrait rien faire si stop() est appelé sans démarrage préalable", () => {
    expect(() => wsServer.stop()).not.toThrow();
  });
});
