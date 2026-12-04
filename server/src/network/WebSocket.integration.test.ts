// server/src/network/WebSocket.integration.test.ts
import WebSocket from "ws";
import { server, wss } from "../../server";

describe("Intégration WebSockets : Communication Client-Serveur", () => {
  const wsClients: WebSocket[] = [];
  const TEST_PORT = 8085;

  beforeAll((done) => {
    server.listen(TEST_PORT, () => {
      setTimeout(done, 500);
    });
  });

  afterAll((done) => {
    for (const wsClient of wsClients) {
      if (wsClient.readyState === WebSocket.OPEN) {
        wsClient.close();
      }
    }
    wss.close(() => {
      server.close(() => {
        done();
      });
    });
  });

  it("devrait recevoir un POSITION_UPDATED après avoir envoyé un PLAYER_MOVE", (done) => {
    const wsClient = new WebSocket(`ws://localhost:${TEST_PORT}`);
    wsClients.push(wsClient);

    wsClient.on("open", () => {
      const moveEvent = {
        event: "PLAYER_MOVE",
        data: { direction: "RIGHT", playerId: "p1", x: 0, y: 0 },
      };
      wsClient.send(JSON.stringify(moveEvent));
    });

    wsClient.on("message", (messageData) => {
      const response = JSON.parse(messageData.toString());

      if (response.event === "POSITION_UPDATED") {
        expect(response.data).toBeDefined();
        done();
      }
    });
  });

  it("diffuse BOMB_EXPLODED aux clients connectés sur le serveur principal", (done) => {
    const bombClient = new WebSocket(`ws://localhost:${TEST_PORT}`);
    wsClients.push(bombClient);
    let openClients = wsClients.filter(
      (wsClient) => wsClient.readyState === WebSocket.OPEN,
    ).length;
    let explosionReceipts = 0;

    for (const wsClient of wsClients) {
      const onOpen = () => {
        openClients += 1;
        if (openClients === wsClients.length) {
          bombClient.send(
            JSON.stringify({
              event: "PLACE_BOMB",
              data: { playerId: "main-broadcast-test", x: 0, y: 0 },
            }),
          );
        }
      };

      if (wsClient.readyState !== WebSocket.OPEN) {
        wsClient.on("open", onOpen);
      }

      wsClient.on("message", (messageData) => {
        const response = JSON.parse(messageData.toString());
        if (response.event === "BOMB_EXPLODED") {
          expect(response.data.affectedTiles).toContainEqual({ x: 0, y: 0 });
          explosionReceipts += 1;
          if (explosionReceipts === wsClients.length) {
            done();
          }
        }
      });

      wsClient.on("error", done);
    }
  }, 10000);
});
