/**
 * @jest-environment jsdom
 */

const tickerCallbacks: Array<(ticker: { deltaMS: number }) => void> = [];
const mockAppDestroy = jest.fn();
const mockRendererResize = jest.fn();

jest.mock("pixi.js", () => {
  class MockObservablePoint {
    public x: number = 0;
    public y: number = 0;
    public set(nx: number, ny?: number): void {
      this.x = nx;
      this.y = ny ?? nx;
    }
  }

  class MockContainer {
    public children: MockContainer[] = [];
    public parent: MockContainer | null = null;
    public position = new MockObservablePoint();
    public scale = new MockObservablePoint();
    public width: number = 32;
    public height: number = 32;
    public visible: boolean = true;

    public addChild(...items: MockContainer[]): void {
      for (const item of items) {
        item.parent = this;
        this.children.push(item);
      }
    }

    public removeChild(item: MockContainer): void {
      this.children = this.children.filter((c) => c !== item);
      item.parent = null;
    }

    public removeFromParent(): void {
      if (this.parent) {
        this.parent.children = this.parent.children.filter((c) => c !== this);
        this.parent = null;
      }
    }

    public removeChildren(): MockContainer[] {
      const copy = [...this.children];
      this.children = [];
      return copy;
    }

    public destroy(): void {
      // No-op stub
    }
  }

  class MockSprite extends MockContainer {
    public texture: unknown;
    public anchor = new MockObservablePoint();

    constructor(texture?: unknown) {
      super();
      this.texture = texture;
    }
  }

  class MockGraphics extends MockContainer {
    public ellipse(): MockGraphics {
      return this;
    }
    public rect(): MockGraphics {
      return this;
    }
    public fill(): MockGraphics {
      return this;
    }
    public stroke(): MockGraphics {
      return this;
    }
  }

  class MockTexture {
    public readonly source = { scaleMode: "linear" };
  }

  class MockRectangle {
    constructor(
      public readonly x: number,
      public readonly y: number,
      public readonly width: number,
      public readonly height: number,
    ) {}
  }

  class MockApplication {
    public canvas = document.createElement("canvas");
    public stage = new MockContainer();
    public renderer = {
      resize: mockRendererResize,
      generateTexture: jest.fn(() => new MockTexture()),
    };
    public ticker = {
      add: jest.fn((cb: (ticker: { deltaMS: number }) => void) => {
        tickerCallbacks.push(cb);
      }),
    };

    public async init(): Promise<void> {
      return undefined;
    }

    public destroy = mockAppDestroy;
  }

  return {
    Application: MockApplication,
    Assets: { load: jest.fn(async () => new MockTexture()) },
    Container: MockContainer,
    Graphics: MockGraphics,
    Rectangle: MockRectangle,
    Sprite: MockSprite,
    Texture: MockTexture,
  };
});

import { Container } from "pixi.js";
import { EventBus } from "../core/EventBus";
import { ArenaRenderer } from "./ArenaRenderer";

function stepTicks(frames: number, deltaMS: number = 60): void {
  for (let i = 0; i < frames; i += 1) {
    for (const cb of tickerCallbacks) {
      cb({ deltaMS });
    }
  }
}

describe("ArenaRenderer", () => {
  let host: HTMLElement;
  let bus: EventBus;
  let renderer: ArenaRenderer;

  beforeEach(() => {
    tickerCallbacks.length = 0;
    jest.clearAllMocks();
    host = document.createElement("div");
    Object.defineProperty(host, "clientWidth", { value: 900, configurable: true });
    Object.defineProperty(host, "clientHeight", { value: 700, configurable: true });
    document.body.appendChild(host);

    bus = new EventBus();
    renderer = new ArenaRenderer(host, bus, "p1");
  });

  afterEach(() => {
    renderer.destroy();
    host.remove();
  });

  it("initialise le canvas, les couches et réagit au redimensionnement", async () => {
    await renderer.init();
    expect(host.querySelector("canvas")).not.toBeNull();
    expect(mockRendererResize).toHaveBeenCalledWith(900, 700);

    window.dispatchEvent(new Event("resize"));
    expect(mockRendererResize).toHaveBeenCalledTimes(2);
  });

  it("enchaîne les déplacements joueurs sans perte et rattrape les files longues", async () => {
    const addChildSpy = jest.spyOn(Container.prototype, "addChild");
    await renderer.init();
    const initialChildren = addChildSpy.mock.calls.length;

    // Pas rapide + queue jusqu'à débordement (>3 pas)
    bus.emit("player:moved", { playerId: "p1", x: 1, y: 0, direction: "RIGHT" });
    bus.emit("player:moved", { playerId: "p1", x: 2, y: 0, direction: "RIGHT" });
    bus.emit("player:moved", { playerId: "p1", x: 3, y: 0, direction: "RIGHT" });
    bus.emit("player:moved", { playerId: "p1", x: 4, y: 0, direction: "RIGHT" });
    bus.emit("player:moved", { playerId: "p1", x: 5, y: 0, direction: "RIGHT" });

    // Avance de plusieurs ticks pour vider les animations sans recréer le sprite de p1
    stepTicks(10, 60);
    expect(addChildSpy.mock.calls).toHaveLength(initialChildren);

    // Création dynamique d'un joueur 3 (p3)
    bus.emit("player:moved", { playerId: "p3", x: 11, y: 0, direction: "LEFT" });
    stepTicks(5, 60);
    expect(addChildSpy.mock.calls.length).toBeGreaterThan(initialChildren);
    expect(tickerCallbacks).toHaveLength(1);
    addChildSpy.mockRestore();
  });

  it("affiche bombes, explosions en croix, caisses détruites, bonus et élimination", async () => {
    const addChildSpy = jest.spyOn(Container.prototype, "addChild");
    const removeSpy = jest.spyOn(Container.prototype, "removeFromParent");
    const destroySpy = jest.spyOn(Container.prototype, "destroy");

    await renderer.init();
    renderer.setLocalPlayerId("p1");

    // Rechargement complet de grille + démarrage
    bus.emit("game:started", {
      lobbyId: "room",
      players: [
        { playerId: "p1", x: 0, y: 0, direction: "DOWN" },
        { playerId: "p2", x: 12, y: 12, direction: "UP" },
      ],
      grid: [
        [0, 2, 0, 1],
        [0, 1, 2, 0],
      ],
    });
    bus.emit("grid:updated", {
      grid: [
        [0, 2, 0, 1],
        [0, 1, 2, 0],
      ],
    });

    // Pose puis explosion de bombe avec ID explicite et fallback coordonnées
    bus.emit("bomb:placed", { bombId: "b1", playerId: "p1", x: 2, y: 0 });
    bus.emit("bomb:placed", { playerId: "p2", x: 0, y: 1 });
    stepTicks(4, 100);

    bus.emit("bomb:exploded", {
      bombId: "b1",
      x: 2,
      y: 0,
      affectedTiles: [
        { x: 2, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 1 },
      ],
      destroyedCrates: [{ x: 1, y: 0 }],
    });
    bus.emit("bomb:exploded", {
      x: 0,
      y: 1,
      affectedTiles: [],
      destroyedCrates: [],
    });

    // Bonus apparu puis collecté
    bus.emit("bonus:spawned", { bonusId: "bon-1", type: "FIRE_UP", x: 1, y: 0 });
    stepTicks(3, 100);
    bus.emit("bonus:collected", {
      bonusId: "bon-1",
      playerId: "p1",
      type: "FIRE_UP",
    });

    // Élimination joueur et avancée des animations jusqu'à expiration
    bus.emit("player:eliminated", { playerId: "p2", x: 0, y: 1 });
    bus.emit("player:moved", { playerId: "p2", x: 1, y: 1 }); // ignoré car KO
    stepTicks(15, 100);

    expect(removeSpy).toHaveBeenCalled();
    expect(destroySpy).toHaveBeenCalled();
    expect(addChildSpy.mock.calls.some(([child]) => !child.visible)).toBe(true);

    addChildSpy.mockRestore();
    removeSpy.mockRestore();
    destroySpy.mockRestore();
  });

  it("nettoie proprement l'application PixiJS, ResizeObserver et annule une init interrompue", async () => {
    const mockObserve = jest.fn();
    const mockDisconnect = jest.fn();
    const observerCallbacks: Array<() => void> = [];
    const prevObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = jest.fn((cb: () => void) => {
      observerCallbacks.push(cb);
      return {
        observe: mockObserve,
        disconnect: mockDisconnect,
        unobserve: jest.fn(),
      };
    }) as unknown as typeof ResizeObserver;

    await renderer.init();
    expect(mockObserve).toHaveBeenCalledWith(host);
    observerCallbacks[0]?.();

    renderer.destroy();
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    expect(mockAppDestroy).toHaveBeenCalledTimes(1);
    expect(host.children).toHaveLength(0);

    // Vérifie l'annulation propre si destroy() survient pendant init()
    const abortedRenderer = new ArenaRenderer(host, bus, "p1");
    const pendingInit = abortedRenderer.init();
    abortedRenderer.destroy();
    await pendingInit;
    expect(mockAppDestroy).toHaveBeenCalledTimes(2);
    expect(mockObserve).toHaveBeenCalledTimes(1);

    globalThis.ResizeObserver = prevObserver;
  });

  it("applique un état initial GAME_STATE tardif avec des identifiants réseau quelconques", async () => {
    const addChildSpy = jest.spyOn(Container.prototype, "addChild");
    const onlineRenderer = new ArenaRenderer(host, bus, "player-alpha");
    await onlineRenderer.init();

    const beforeApply = addChildSpy.mock.calls.length;
    onlineRenderer.applyInitialState({
      lobbyId: "default_room",
      players: [
        { playerId: "player-alpha", x: 0, y: 0 },
        { playerId: "player-beta", x: 12, y: 0 },
      ],
      grid: [
        [0, 1],
        [2, 0],
      ],
    });

    expect(addChildSpy.mock.calls.length).toBeGreaterThan(beforeApply);
    addChildSpy.mockRestore();
    onlineRenderer.destroy();
  });
});
