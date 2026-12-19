// server/src/network/WebSocket.integration.test.ts
import WebSocket from "ws";
import { server, wss } from "../../server";
import { EventRouter } from "./EventRouter";

describe("Intégration WebSockets : Communication Client-Serveur", () => {
  let wsClient: WebSocket | null = null;
  let wsClient2: WebSocket | null = null;
  const TEST_PORT = 8085;

  beforeAll((done) => {
    server.listen(TEST_PORT, () => {
      setTimeout(done, 500);
    });
  });

  beforeEach(() => {
    EventRouter.reset();
  });

  afterEach((done) => {
    const clients = [wsClient, wsClient2].filter(
      (c): c is WebSocket => c !== null && c.readyState !== WebSocket.CLOSED
    );
    wsClient = null;
    wsClient2 = null;

    if (clients.length === 0) {
      done();
      return;
    }

    let remaining = clients.length;
    const onClosed = () => {
      remaining -= 1;
      if (remaining === 0) {
        done();
      }
    };

    for (const client of clients) {
      client.once("close", onClosed);
      client.close();
    }
  });

  afterAll((done) => {
    wss.clients.forEach((client) => client.terminate());
    wss.close(() => {
      server.close(() => {
        done();
      });
    });
  });

  it("devrait recevoir un POSITION_UPDATED après avoir envoyé un PLAYER_MOVE", (done) => {
    wsClient = new WebSocket(`ws://localhost:${TEST_PORT}`);

    wsClient.on("open", () => {
      const moveEvent = {
        event: "PLAYER_MOVE",
        data: { direction: "RIGHT", playerId: "p1", x: 0, y: 0 },
      };
      wsClient?.send(JSON.stringify(moveEvent));
    });

    wsClient.on("message", (messageData) => {
      const response = JSON.parse(messageData.toString()) as {
        event: string;
        data: Record<string, unknown>;
      };

      if (response.event === "POSITION_UPDATED") {
        expect(response.data).toBeDefined();
        done();
      }
    });
  });

  it("devrait diffuser POSITION_UPDATED à un second client connecté (Broadcast)", (done) => {
    wsClient = new WebSocket(`ws://localhost:${TEST_PORT}`);
    wsClient2 = new WebSocket(`ws://localhost:${TEST_PORT}`);
    let connectedCount = 0;

    const trySendMove = () => {
      connectedCount += 1;
      if (connectedCount === 2) {
        wsClient?.send(
          JSON.stringify({
            event: "PLAYER_MOVE",
            data: { direction: "DOWN", playerId: "p_broadcast", x: 0, y: 0 },
          })
        );
      }
    };

    wsClient.on("open", trySendMove);
    wsClient2.on("open", trySendMove);
    wsClient.on("error", done);
    wsClient2.on("error", done);

    wsClient2.on("message", (messageData) => {
      const response = JSON.parse(messageData.toString()) as {
        event: string;
        data?: { playerId?: string; direction?: string; y?: number };
      };
      if (
        response.event === "POSITION_UPDATED" &&
        response.data?.playerId === "p_broadcast"
      ) {
        expect(response.data.direction).toBe("DOWN");
        expect(response.data.y).toBe(1);
        done();
      }
    });
  });

  it("devrait diffuser BOMB_PLACED puis BOMB_EXPLODED à tous les clients après PLACE_BOMB", (done) => {
    const layout = EventRouter.getGrid().getLayout();
    layout[2][2] = 0;
    layout[2][3] = 2;
    layout[2][1] = 0;
    layout[1][2] = 1;
    layout[3][2] = 1;

    wsClient = new WebSocket(`ws://localhost:${TEST_PORT}`);
    wsClient2 = new WebSocket(`ws://localhost:${TEST_PORT}`);
    let openCount = 0;
    let receivedPlaced = false;
    let receivedExplodedClient1 = false;
    let receivedExplodedClient2 = false;
    let finished = false;

    const checkDone = () => {
      if (
        !finished &&
        receivedPlaced &&
        receivedExplodedClient1 &&
        receivedExplodedClient2
      ) {
        finished = true;
        expect(EventRouter.getGrid().getLayout()[2][3]).toBe(0);
        done();
      }
    };

    const onOpen = () => {
      openCount += 1;
      if (openCount === 2) {
        wsClient?.send(
          JSON.stringify({
            event: "PLACE_BOMB",
            data: { playerId: "p1", x: 2, y: 2, radius: 1 },
          })
        );
      }
    };

    wsClient.on("open", onOpen);
    wsClient2.on("open", onOpen);

    wsClient.on("message", (messageData) => {
      const response = JSON.parse(messageData.toString()) as { event: string };
      if (response.event === "BOMB_PLACED") {
        receivedPlaced = true;
      } else if (response.event === "BOMB_EXPLODED") {
        receivedExplodedClient1 = true;
      }
      checkDone();
    });

    wsClient2.on("message", (messageData) => {
      const response = JSON.parse(messageData.toString()) as {
        event: string;
        data: { destroyedCrates?: Array<{ x: number; y: number }> };
      };
      if (response.event === "BOMB_EXPLODED") {
        expect(response.data.destroyedCrates).toContainEqual({ x: 3, y: 2 });
        receivedExplodedClient2 = true;
      }
      checkDone();
    });
  }, 10000);

  it("devrait renvoyer ERROR en cas de message JSON invalide", (done) => {
    wsClient = new WebSocket(`ws://localhost:${TEST_PORT}`);

    wsClient.on("open", () => {
      wsClient?.send("invalide");
    });

    wsClient.on("message", (messageData) => {
      const response = JSON.parse(messageData.toString()) as {
        event: string;
        data: { code: string };
      };
      expect(response.event).toBe("ERROR");
      expect(response.data.code).toBe("INVALID_JSON");
      done();
    });
  });

  it("devrait diffuser BONUS_COLLECTED avec son slot d'inventaire", (done) => {
    const layout = EventRouter.getGrid().getLayout();
    layout[0][0] = 0;
    layout[0][1] = 0;
    EventRouter.getBonusManager().spawnBonus(1, 0, "SPEED_UP");

    wsClient = new WebSocket(`ws://localhost:${TEST_PORT}`);
    wsClient2 = new WebSocket(`ws://localhost:${TEST_PORT}`);
    let openCount = 0;
    let activationRequested = false;

    const onOpen = () => {
      openCount += 1;
      if (openCount === 2) {
        wsClient?.send(
          JSON.stringify({
            event: "PLAYER_MOVE",
            data: { direction: "RIGHT", playerId: "p_bonus", x: 0, y: 0 },
          })
        );
      }
    };

    wsClient.on("open", onOpen);
    wsClient2.on("open", onOpen);

    wsClient2.on("message", (messageData) => {
      const response = JSON.parse(messageData.toString()) as {
        event: string;
        data?: { bonusId?: string; playerId?: string; type?: string; slot?: number; x?: number; y?: number };
      };
      if (response.event === "BONUS_COLLECTED" && !activationRequested) {
        expect(response.data).toEqual({
          bonusId: "bonus-1",
          playerId: "p_bonus",
          type: "SPEED_UP",
          slot: 1,
          x: 1,
          y: 0,
        });
        activationRequested = true;
        wsClient?.send(
          JSON.stringify({
            event: "USE_BONUS",
            data: { playerId: "p_bonus", slot: 1 },
          })
        );
      } else if (response.event === "BONUS_ACTIVATED") {
        expect(response.data).toEqual({
          playerId: "p_bonus",
          slot: 1,
          type: "SPEED_UP",
        });
        done();
      }
    });
  });
});
