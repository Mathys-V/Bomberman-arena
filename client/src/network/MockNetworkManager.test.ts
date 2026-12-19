import { MockNetworkManager } from "./MockNetworkManager";

describe("MockNetworkManager", () => {
  const testMap = [
    "###",
    "#.#",
    "###",
  ];

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("gère la connexion sans lever d'erreur", () => {
    const mock = new MockNetworkManager();
    expect(() => mock.connect()).not.toThrow();
  });

  it("répond avec POSITION_UPDATED lors de l'envoi d'un PLAYER_MOVE valide", () => {
    const freeMap = [
      "...",
      "...",
      "...",
    ];
    const mock = new MockNetworkManager(freeMap);
    const callback = jest.fn();
    mock.listen(callback);

    mock.sendMessage({
      type: "PLAYER_MOVE",
      payload: { direction: "RIGHT" },
    });

    expect(callback).toHaveBeenCalledWith({
      event: "POSITION_UPDATED",
      data: {
        playerId: "p1",
        x: 2,
        y: 1,
        direction: "RIGHT",
      },
    });
  });

  it("bloque le déplacement si la case cible est un obstacle ou hors limites", () => {
    const mock = new MockNetworkManager(testMap);
    const callback = jest.fn();
    mock.listen(callback);

    // Depuis (1, 1), aller à UP mène à (1, 0) qui est '#'
    mock.sendMessage({
      type: "PLAYER_MOVE",
      payload: { direction: "UP" },
    });

    expect(callback).not.toHaveBeenCalled();

    // Test avec une carte vide pour couvrir le cas row inexistant
    const emptyMapMock = new MockNetworkManager([]);
    const cbEmpty = jest.fn();
    emptyMapMock.listen(cbEmpty);
    emptyMapMock.sendMessage({
      event: "PLAYER_MOVE",
      data: { direction: "DOWN" },
    });
    expect(cbEmpty).not.toHaveBeenCalled();
  });

  it("simule la pose d'une bombe, son explosion en croix et la destruction d'une caisse", () => {
    const arenaMap = [
      "#####",
      "#..B#",
      "#.#.#",
      "#...#",
      "#####",
    ];
    const mock = new MockNetworkManager(arenaMap, 1500, 2);
    const callback = jest.fn();
    mock.listen(callback);

    // J1 est en (1,1) et pose une bombe
    mock.sendMessage({ type: "PLACE_BOMB", payload: {} });

    expect(callback).toHaveBeenCalledWith({
      event: "BOMB_PLACED",
      data: {
        bombId: "mock-bomb-1",
        playerId: "p1",
        x: 1,
        y: 1,
        radius: 2,
      },
    });

    // Avant expiration du délai, pas encore d'explosion
    jest.advanceTimersByTime(1000);
    expect(callback).toHaveBeenCalledTimes(1);

    // Explosion déclenchée à 1500ms
    jest.advanceTimersByTime(500);
    expect(callback).toHaveBeenCalledTimes(2);
    expect(callback).toHaveBeenLastCalledWith({
      event: "BOMB_EXPLODED",
      data: {
        bombId: "mock-bomb-1",
        x: 1,
        y: 1,
        affectedTiles: [
          { x: 1, y: 1 },
          { x: 2, y: 1 },
          { x: 3, y: 1 },
          { x: 1, y: 2 },
          { x: 1, y: 3 },
        ],
        destroyedCrates: [{ x: 3, y: 1 }],
      },
    });

    // La caisse en (3,1) étant détruite, J1 peut maintenant s'y rendre
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "RIGHT" } });
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "RIGHT" } });
    expect(callback).toHaveBeenLastCalledWith({
      event: "POSITION_UPDATED",
      data: {
        playerId: "p1",
        x: 3,
        y: 1,
        direction: "RIGHT",
      },
    });
  });

  it("gère l'explosion de bombe même sans carte définie", () => {
    const mock = new MockNetworkManager(undefined, 500, 1);
    const callback = jest.fn();
    mock.listen(callback);

    mock.sendMessage({ event: "PLACE_BOMB", data: {} });
    jest.advanceTimersByTime(500);

    expect(callback).toHaveBeenLastCalledWith({
      event: "BOMB_EXPLODED",
      data: {
        bombId: "mock-bomb-1",
        x: 1,
        y: 1,
        affectedTiles: [
          { x: 1, y: 1 },
          { x: 2, y: 1 },
          { x: 0, y: 1 },
          { x: 1, y: 2 },
          { x: 1, y: 0 },
        ],
        destroyedCrates: [],
      },
    });
  });

  it("simule l'événement JOIN_LOBBY et répond avec LOBBY_UPDATED", () => {
    const mock = new MockNetworkManager();
    const callback = jest.fn();
    mock.listen(callback);

    mock.sendMessage({
      type: "JOIN_LOBBY",
      payload: { playerName: "Lukas" },
    });

    expect(callback).toHaveBeenCalledWith({
      event: "LOBBY_UPDATED",
      data: {
        lobbyId: "mock_room",
        status: "waiting",
        players: [{ id: "p1", name: "Lukas", ready: true }],
      },
    });

    // Sans pseudo fourni -> repli sur Player1
    mock.sendMessage({ event: "JOIN_LOBBY", data: {} });
    expect(callback).toHaveBeenLastCalledWith({
      event: "LOBBY_UPDATED",
      data: {
        lobbyId: "mock_room",
        status: "waiting",
        players: [{ id: "p1", name: "Player1", ready: true }],
      },
    });
  });

  it("permet d'injecter des déplacements distants pour le Joueur 2", () => {
    const mock = new MockNetworkManager();
    const callback = jest.fn();
    mock.listen(callback);

    mock.simulateRemoteMove({
      playerId: "p2",
      x: 10,
      y: 11,
      direction: "LEFT",
    });

    expect(callback).toHaveBeenCalledWith({
      event: "POSITION_UPDATED",
      data: {
        playerId: "p2",
        x: 10,
        y: 11,
        direction: "LEFT",
      },
    });
  });

  it("exécute la patrouille automatique du bot et ignore un second démarrage", () => {
    const mock = new MockNetworkManager();
    const callback = jest.fn();
    mock.listen(callback);

    mock.startBotSimulation(500);
    mock.startBotSimulation(500); // ne doit pas créer de second timer

    jest.advanceTimersByTime(500);
    expect(callback).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(500);
    expect(callback).toHaveBeenCalledTimes(2);

    mock.stopBotSimulation();
    jest.advanceTimersByTime(500);
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it("nettoie les écouteurs, le bot et les minuteries de bombes lors du disconnect()", () => {
    const mock = new MockNetworkManager(undefined, 200, 1);
    const callback = jest.fn();
    mock.listen(callback);
    mock.startBotSimulation(100);
    mock.sendMessage({ type: "PLACE_BOMB", payload: {} });

    expect(callback).toHaveBeenCalledTimes(1); // BOMB_PLACED uniquement

    mock.disconnect();
    jest.advanceTimersByTime(500);

    // Aucun événement supplémentaire (ni bot, ni explosion) après disconnect
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("simule une partie complète (Lobby Ready, Start, Bonus, Bombe limite et Game Over)", () => {
    const smallMap = [
      "..B..",
      ".#.#.",
      ".....",
      ".#.#.",
      ".....",
    ];
    const mock = new MockNetworkManager(smallMap, 1000, 2, {
      fullSimulation: true,
      p1Start: { x: 0, y: 0 },
      p2Start: { x: 4, y: 4 },
      bonusDropChance: 1.0, // garantit le spawn d'un bonus à la casse détruite
    });
    const events: Array<{ event?: string; data?: Record<string, unknown> }> = [];
    mock.listen((msg) => {
      events.push(msg as { event?: string; data?: Record<string, unknown> });
    });

    mock.sendMessage({ type: "JOIN_LOBBY", payload: { playerName: "Lukas" } });
    mock.sendMessage({ type: "PLAYER_READY", payload: { ready: true } });
    mock.sendMessage({ type: "START_GAME", payload: {} });

    expect(events.some((e) => e.event === "GAME_STARTED")).toBe(true);

    // Pose bombe en (0,0), essaye d'en poser une 2e (limitée à 1)
    mock.sendMessage({ type: "PLACE_BOMB", payload: {} });
    mock.sendMessage({ type: "PLACE_BOMB", payload: {} });
    expect(events.filter((e) => e.event === "BOMB_PLACED")).toHaveLength(1);

    // Recule puis se place à côté pour ne pas rester sur la bombe, puis ramasse le bonus en (2,0)
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "RIGHT" } });
    // Ne peut pas revenir sur la bombe en (0,0)
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "LEFT" } });
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "DOWN" } });
    // Se cache en (0,1)? Non, (1,0) puis (1,1) est mur! Va à (2,0)? B en (2,0)! Donc on se met hors portée? En (0,0) rayon 2 touche (2,0) et (0,2)!
    // On avance à (1,0) avant explosion pour tester l'élimination de J1 et GAME_OVER!
    jest.advanceTimersByTime(1000);

    expect(events.some((e) => e.event === "BONUS_SPAWNED")).toBe(true);
    expect(events.some((e) => e.event === "PLAYER_ELIMINATED")).toBe(true);
    expect(events.some((e) => e.event === "GAME_OVER")).toBe(true);

    mock.disconnect();
  });

  it("gère le ramassage des bonus BOMB_UP et FIRE_UP et les tirs autonomes du bot", () => {
    const laneMap = [
      ".B.....",
      "..#.#.#",
      ".......",
      ".#.#.#.",
      ".......",
    ];
    const mock = new MockNetworkManager(laneMap, 500, 1, {
      fullSimulation: true,
      p1Start: { x: 0, y: 0 },
      p2Start: { x: 6, y: 4 },
      bonusDropChance: 1.0,
    });
    const events: Array<{ event?: string; data?: Record<string, unknown> }> = [];
    mock.listen((msg) => {
      events.push(msg as { event?: string; data?: Record<string, unknown> });
    });

    mock.sendMessage({ type: "START_GAME", payload: {} });
    // Pose bombe en (0,0) qui touche (1,0) (caisse B), J1 s'éloigne en (0,2)
    mock.sendMessage({ type: "PLACE_BOMB", payload: {} });
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "DOWN" } });
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "DOWN" } });
    jest.advanceTimersByTime(500);

    // Bonus BOMB_UP apparu en (1,0), J1 va le chercher : (0,2)->(0,1)->(0,0)->(1,0)
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "UP" } });
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "UP" } });
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "RIGHT" } });

    expect(events.some((e) => e.event === "BONUS_COLLECTED")).toBe(true);
    expect(
      events.find((e) => e.event === "BONUS_COLLECTED")?.data?.slot,
    ).toBe(1);
    expect(events.some((e) => e.event === "BONUS_ACTIVATED")).toBe(false);

    mock.sendMessage({ type: "USE_BONUS", payload: { slot: 1 } });
    expect(events.some((e) => e.event === "BONUS_ACTIVATED")).toBe(true);

    mock.sendMessage({ type: "PLACE_BOMB", payload: {} });
    mock.sendMessage({ type: "PLAYER_MOVE", payload: { direction: "RIGHT" } });
    mock.sendMessage({ type: "PLACE_BOMB", payload: {} });
    expect(events.filter((e) => e.event === "BOMB_PLACED")).toHaveLength(3);

    // Fait patrouiller le bot sur une carte contenant une caisse adjacente
    const botBombMap = [
      "......B".split("").join(""),
      ".#.#.#.",
      ".......",
      ".#.#.#.",
      ".....B.",
    ];
    const botMock = new MockNetworkManager(botBombMap, 1000, 2, {
      fullSimulation: true,
      p1Start: { x: 0, y: 0 },
      p2Start: { x: 6, y: 4 },
      botCount: 2,
      bonusDropChance: 0.2,
    });
    const botEvents: Array<{ event?: string; data?: Record<string, unknown> }> = [];
    botMock.listen((msg) => {
      botEvents.push(msg as { event?: string; data?: Record<string, unknown> });
    });

    botMock.sendMessage({ type: "SET_BOT_COUNT", payload: { botCount: 3 } });
    expect(botEvents.some((e) => e.event === "LOBBY_UPDATED")).toBe(true);

    botMock.sendMessage({ type: "START_GAME", payload: {} });
    botMock.startBotSimulation(200);
    jest.advanceTimersByTime(600);
    expect(
      botEvents.some(
        (e) =>
          e.event === "BOMB_PLACED" &&
          typeof e.data?.playerId === "string" &&
          e.data.playerId !== "p1",
      ),
    ).toBe(true);

    mock.disconnect();
    botMock.disconnect();
  });

  it("annule les bombes en attente après GAME_OVER et réinitialise l'état lors d'un nouveau START_GAME", () => {
    const dualBombMap = [
      ".......",
      ".#.#.#.",
      ".......",
      ".#.#.#.",
      ".....B.",
    ];
    const mock = new MockNetworkManager(dualBombMap, 1000, 1, {
      fullSimulation: true,
      p1Start: { x: 0, y: 0 },
      p2Start: { x: 6, y: 4 },
      bonusDropChance: 0,
    });
    const events: Array<{ event?: string }> = [];
    mock.listen((msg) => {
      events.push(msg as { event?: string });
    });

    mock.sendMessage({ type: "START_GAME", payload: {} });
    // p1 pose sa bombe en (0,0) et reste sur place pour perdre à t=1000ms
    mock.sendMessage({ type: "PLACE_BOMB", payload: {} });
    // Le bot pose une seconde bombe à t=200ms (devrait exploser à t=1200ms)
    mock.startBotSimulation(200);
    jest.advanceTimersByTime(400);
    expect(events.filter((e) => e.event === "BOMB_PLACED")).toHaveLength(2);

    // À t=1000ms, p1 est éliminé -> GAME_OVER doit annuler la bombe du bot
    jest.advanceTimersByTime(600);
    expect(events.some((e) => e.event === "GAME_OVER")).toBe(true);
    expect(events.filter((e) => e.event === "BOMB_EXPLODED")).toHaveLength(1);

    jest.advanceTimersByTime(2000);
    expect(events.filter((e) => e.event === "BOMB_EXPLODED")).toHaveLength(1);

    // Un second START_GAME réinitialise complètement l'état
    mock.sendMessage({ type: "START_GAME", payload: {} });
    const startEvents = events.filter((e) => e.event === "GAME_STARTED");
    expect(startEvents).toHaveLength(2);
    mock.sendMessage({ type: "PLACE_BOMB", payload: {} });
    expect(events.filter((e) => e.event === "BOMB_PLACED")).toHaveLength(3);

    mock.disconnect();
  });
});
