// server/src/network/EventRouter.test.ts
import { EventRouter } from "./EventRouter";
import { Grid } from "../engine/Grid";

function createEmptyGrid(size = 13): Grid {
  const grid = new Grid(size, size);
  grid.getLayout().forEach((row) => row.fill(0));
  return grid;
}

describe("EventRouter (WebSocket Logic)", () => {
  beforeEach(() => {
    EventRouter.resetForNewMatch(createEmptyGrid());
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("doit traiter correctement l événement JOIN_LOBBY", () => {
    const raw = JSON.stringify({
      event: "JOIN_LOBBY",
      data: { lobbyId: "room_123", playerId: "p1", name: "Player" },
    });

    const response = EventRouter.handleMessage(raw);

    expect(response).not.toBeNull();
    expect(response?.event).toBe("LOBBY_UPDATED");

    const data = response?.data as {
      lobbyId: string;
      players: Array<{ name: string }>;
    };

    expect(data.lobbyId).toBe("room_123");
    expect(data.players[0].name).toBe("Player");
  });

  it("doit appliquer les valeurs par défaut pour JOIN_LOBBY si data est incomplet", () => {
    const raw = JSON.stringify({
      event: "JOIN_LOBBY",
      data: {},
    });

    const response = EventRouter.handleMessage(raw);

    expect(response).not.toBeNull();
    expect(response?.event).toBe("LOBBY_UPDATED");

    const data = response?.data as {
      lobbyId: string;
      players: Array<{ id: string; name: string }>;
    };

    expect(data.lobbyId).toBe("default_room");
    expect(data.players[0].id).toBe("unknown");
    expect(data.players[0].name).toBe("Player");
  });

  it("doit traiter correctement l événement PLAYER_MOVE", () => {
    const grid = new Grid(5, 5);
    grid.getLayout().forEach((row) => row.fill(0));
    grid.getLayout()[3][2] = 1;
    EventRouter.setGrid(grid);

    const raw = JSON.stringify({
      event: "PLAYER_MOVE",
      data: { direction: "RIGHT", playerId: "move-test-player", x: 1, y: 3 },
    });

    const response = EventRouter.handleMessage(raw);

    expect(response).not.toBeNull();
    expect(response?.event).toBe("POSITION_UPDATED");

    const data = response?.data as {
      direction: string;
      playerId: string;
      x: number;
      y: number;
    };

    expect(data.direction).toBe("RIGHT");
    expect(data.playerId).toBe("move-test-player");
    expect(data.x).toBe(1);
    expect(data.y).toBe(3);
  });

  it("doit renvoyer UNKNOWN_EVENT pour un événement non reconnu", () => {
    const raw = JSON.stringify({
      event: "NON_EXISTING_EVENT",
      data: {},
    });

    const response = EventRouter.handleMessage(raw);

    expect(response).not.toBeNull();
    expect(response?.event).toBe("ERROR");

    const data = response?.data as { code: string };
    expect(data.code).toBe("UNKNOWN_EVENT");
  });

  it("doit retourner une erreur si le JSON est mal formé", () => {
    const raw = "Ceci n est pas du JSON";

    const response = EventRouter.handleMessage(raw);

    expect(response).not.toBeNull();
    expect(response?.event).toBe("ERROR");

    const data = response?.data as { code: string };
    expect(data.code).toBe("INVALID_JSON");
  });

  it("doit renvoyer INVALID_MESSAGE pour un JSON sans événement", () => {
    const response = EventRouter.handleMessage("null");

    expect(response?.event).toBe("ERROR");
    expect(response?.data.code).toBe("INVALID_MESSAGE");
  });

  it("doit diffuser les cases touchées et les caisses détruites après le délai de la bombe", () => {
    jest.useFakeTimers();
    const grid = createEmptyGrid(5);
    grid.getLayout()[2][3] = 2;
    EventRouter.setGrid(grid);

    const listener = jest.fn();
    const unsubscribe = EventRouter.subscribeToBroadcast(listener);
    const response = EventRouter.handleMessage(
      JSON.stringify({
        event: "PLACE_BOMB",
        data: { playerId: "bomb-test-player", x: 2, y: 2 },
      }),
    );

    expect(response?.event).toBe("BOMB_PLACED");
    expect(listener).not.toHaveBeenCalled();

    jest.advanceTimersByTime(2999);
    expect(listener).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(listener).toHaveBeenCalledWith({
      event: "BOMB_EXPLODED",
      data: {
        playerId: "bomb-test-player",
        x: 2,
        y: 2,
        affectedTiles: [
          { x: 2, y: 2 },
          { x: 3, y: 2 },
          { x: 1, y: 2 },
          { x: 0, y: 2 },
          { x: 2, y: 3 },
          { x: 2, y: 4 },
          { x: 2, y: 1 },
          { x: 2, y: 0 },
        ],
        destroyedCrates: [{ x: 3, y: 2 }],
      },
    });

    unsubscribe();
  });

  it("annonce le dernier survivant après une explosion", () => {
    const listener = jest.fn();
    const unsubscribe = EventRouter.subscribeToBroadcast(listener);

    EventRouter.handleMessage(
      JSON.stringify({
        event: "JOIN_LOBBY",
        data: { playerId: "winner-test-p1" },
      }),
    );
    EventRouter.handleMessage(
      JSON.stringify({
        event: "JOIN_LOBBY",
        data: { playerId: "winner-test-p2" },
      }),
    );
    for (let i = 0; i < 3; i += 1) {
      EventRouter.handleMessage(
        JSON.stringify({
          event: "PLAYER_MOVE",
          data: { playerId: "winner-test-p2", direction: "RIGHT" },
        }),
      );
    }

    jest.useFakeTimers();
    EventRouter.handleMessage(
      JSON.stringify({
        event: "PLACE_BOMB",
        data: { playerId: "winner-test-p1" },
      }),
    );
    jest.advanceTimersByTime(3000);

    expect(listener).toHaveBeenNthCalledWith(1, {
      event: "BOMB_EXPLODED",
      data: expect.objectContaining({ playerId: "winner-test-p1" }),
    });
    expect(listener).toHaveBeenNthCalledWith(2, {
      event: "GAME_OVER",
      data: { winnerId: "winner-test-p2", reason: "last_player_standing" },
    });
    expect(
      EventRouter.handleMessage(
        JSON.stringify({
          event: "PLACE_BOMB",
          data: { playerId: "winner-test-p2" },
        }),
      )?.event,
    ).toBe("ERROR");

    unsubscribe();
  });

  it("déclare un nul et ignore les bombes de l’ancienne partie après redémarrage", () => {
    jest.useFakeTimers();
    const listener = jest.fn();
    const unsubscribe = EventRouter.subscribeToBroadcast(listener);

    for (const playerId of ["draw-test-p1", "draw-test-p2"]) {
      EventRouter.handleMessage(
        JSON.stringify({
          event: "JOIN_LOBBY",
          data: { playerId },
        }),
      );
    }

    EventRouter.handleMessage(
      JSON.stringify({
        event: "PLACE_BOMB",
        data: { playerId: "draw-test-p1" },
      }),
    );
    jest.advanceTimersByTime(1000);
    EventRouter.handleMessage(
      JSON.stringify({
        event: "PLACE_BOMB",
        data: { playerId: "draw-test-p2" },
      }),
    );
    jest.advanceTimersByTime(2000);

    expect(listener).toHaveBeenNthCalledWith(2, {
      event: "GAME_OVER",
      data: { winnerId: null, reason: "draw" },
    });

    const rematchResponse = EventRouter.handleMessage(
      JSON.stringify({
        event: "JOIN_LOBBY",
        data: { playerId: "rematch-test-p1" },
      }),
    );
    expect(rematchResponse?.event).toBe("LOBBY_UPDATED");

    const bombResponse = EventRouter.handleMessage(
      JSON.stringify({
        event: "PLACE_BOMB",
        data: { playerId: "rematch-test-p1" },
      }),
    );
    expect(bombResponse?.event).toBe("BOMB_PLACED");

    jest.advanceTimersByTime(1000);
    expect(listener).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(2000);
    expect(listener).toHaveBeenNthCalledWith(4, {
      event: "GAME_OVER",
      data: { winnerId: null, reason: "draw" },
    });

    unsubscribe();
  });
});
