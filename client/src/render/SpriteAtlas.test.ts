const mockLoad = jest.fn();

jest.mock("pixi.js", () => {
  class MockTexture {
    public readonly source: { scaleMode: string };
    public readonly frame?: unknown;

    constructor(opts?: { source?: { scaleMode: string }; frame?: unknown }) {
      this.source = opts?.source ?? { scaleMode: "linear" };
      this.frame = opts?.frame;
    }
  }

  class MockGraphics {
    public rect(): MockGraphics {
      return this;
    }
    public fill(): MockGraphics {
      return this;
    }
  }

  class MockRectangle {
    public readonly x: number;
    public readonly y: number;
    public readonly width: number;
    public readonly height: number;
    constructor(x: number, y: number, w: number, h: number) {
      this.x = x;
      this.y = y;
      this.width = w;
      this.height = h;
    }
  }

  return {
    Assets: { load: mockLoad },
    Graphics: MockGraphics,
    Rectangle: MockRectangle,
    Texture: MockTexture,
    Application: jest.fn(),
  };
});

import { Application, Texture } from "pixi.js";
import {
  ArenaAssetUrls,
  createFallbackAtlas,
  cropTexture,
  loadSpriteAtlas,
} from "./SpriteAtlas";

describe("SpriteAtlas", () => {
  const dummyApp = {
    renderer: {
      generateTexture: jest.fn(() => new Texture()),
    },
  } as unknown as Application;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("découpe une texture en activant le mode nearest", () => {
    const base = new Texture();
    const cropped = cropTexture(base, 16, 32, 20, 24);
    expect(base.source.scaleMode).toBe("nearest");
    expect(cropped).toBeInstanceOf(Texture);
  });

  it("génère un atlas de secours complet si aucune URL n'est fournie", async () => {
    const atlas = await loadSpriteAtlas(dummyApp);
    expect(atlas.grassTiles).toHaveLength(1);
    expect(atlas.crateFrames).toHaveLength(5);
    expect(atlas.bombFrames).toHaveLength(3);
    expect(atlas.explosionFrames.center).toHaveLength(4);
    expect(atlas.playerSheets).toHaveLength(4);
    expect(mockLoad).not.toHaveBeenCalled();
  });

  it("charge et découpe toutes les planches PNG à partir des URLs fournies", async () => {
    mockLoad.mockImplementation(async () => new Texture());
    const urls: ArenaAssetUrls = {
      grass: "grass.png",
      solidBlock: "solid.png",
      crateSheet: "crate.png",
      bombSheet: "bomb.png",
      explosionSheet: "exp.png",
      deathSheet: "death.png",
      bonusSheet: "bonus.png",
      players: ["p1.png", "p2.png", "p3.png", "p4.png"],
    };

    const atlas = await loadSpriteAtlas(dummyApp, urls);

    expect(mockLoad).toHaveBeenCalledTimes(11);
    expect(atlas.grassTiles).toHaveLength(6);
    expect(atlas.crateFrames).toHaveLength(5);
    expect(atlas.bombFrames).toHaveLength(3);
    expect(atlas.deathFrames).toHaveLength(9);
    expect(atlas.playerSheets).toHaveLength(4);
    expect(atlas.playerSheets[0].DOWN).toHaveLength(7);
  });

  it("bascule sur l'atlas de secours en cas d'échec du chargement Assets", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    mockLoad.mockRejectedValueOnce(new Error("404 Not Found"));
    const urls: ArenaAssetUrls = {
      grass: "missing.png",
      solidBlock: "solid.png",
      crateSheet: "crate.png",
      bombSheet: "bomb.png",
      explosionSheet: "exp.png",
      deathSheet: "death.png",
      bonusSheet: "bonus.png",
      players: ["p1.png", "p2.png", "p3.png", "p4.png"],
    };

    const atlas = await loadSpriteAtlas(dummyApp, urls);

    expect(warnSpy).toHaveBeenCalled();
    expect(atlas.grassTiles).toHaveLength(1);
    expect(createFallbackAtlas(dummyApp).playerSheets).toHaveLength(4);
    warnSpy.mockRestore();
  });
});
