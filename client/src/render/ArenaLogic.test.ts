import {
  buildTileCoordinateSet,
  classifyExplosionTile,
  computeViewportFit,
  gridToPixelOffset,
  resolveMoveDirection,
  resolvePlayerPaletteIndex,
} from "./ArenaLogic";

describe("ArenaLogic", () => {
  it("calcule le décalage pixel en intégrant la bordure murale", () => {
    expect(gridToPixelOffset(0, 32, 1)).toBe(32);
    expect(gridToPixelOffset(5, 32, 1)).toBe(192);
    expect(gridToPixelOffset(-1, 32, 1)).toBe(0);
  });

  it("résout la direction de déplacement à partir d'un vecteur ou d'une valeur explicite", () => {
    expect(resolveMoveDirection(1, 1, 2, 1)).toBe("RIGHT");
    expect(resolveMoveDirection(2, 1, 1, 1)).toBe("LEFT");
    expect(resolveMoveDirection(1, 1, 1, 2)).toBe("DOWN");
    expect(resolveMoveDirection(1, 2, 1, 1)).toBe("UP");
    expect(resolveMoveDirection(1, 1, 1, 1, "LEFT")).toBe("LEFT");
  });

  it("attribue un index de palette 0..3 stable aux joueurs connus et dynamiques", () => {
    expect(resolvePlayerPaletteIndex("p1")).toBe(0);
    expect(resolvePlayerPaletteIndex("player2")).toBe(1);
    expect(resolvePlayerPaletteIndex("p3")).toBe(2);
    expect(resolvePlayerPaletteIndex("p4")).toBe(3);

    const customIdx = resolvePlayerPaletteIndex("bot-alpha");
    expect(customIdx).toBeGreaterThanOrEqual(0);
    expect(customIdx).toBeLessThan(4);
    expect(resolvePlayerPaletteIndex("bot-alpha")).toBe(customIdx);
  });

  it("classifie correctement chaque segment de flamme d'une explosion en croix", () => {
    const origin = { x: 5, y: 5 };
    const tiles = [
      origin,
      { x: 4, y: 5 },
      { x: 3, y: 5 },
      { x: 6, y: 5 },
      { x: 7, y: 5 },
      { x: 5, y: 4 },
      { x: 5, y: 6 },
      { x: 5, y: 7 },
    ];
    const set = buildTileCoordinateSet(tiles);

    expect(classifyExplosionTile(origin, origin, set)).toEqual({
      kind: "center",
      flipX: false,
      flipY: false,
    });
    expect(classifyExplosionTile(origin, { x: 4, y: 5 }, set)).toEqual({
      kind: "horizMid",
      flipX: false,
      flipY: false,
    });
    expect(classifyExplosionTile(origin, { x: 3, y: 5 }, set)).toEqual({
      kind: "horizTip",
      flipX: false,
      flipY: false,
    });
    expect(classifyExplosionTile(origin, { x: 7, y: 5 }, set)).toEqual({
      kind: "horizTip",
      flipX: true,
      flipY: false,
    });
    expect(classifyExplosionTile(origin, { x: 5, y: 4 }, set)).toEqual({
      kind: "vertTip",
      flipX: false,
      flipY: false,
    });
    expect(classifyExplosionTile(origin, { x: 5, y: 6 }, set)).toEqual({
      kind: "vertMid",
      flipX: false,
      flipY: false,
    });
    expect(classifyExplosionTile(origin, { x: 5, y: 7 }, set)).toEqual({
      kind: "vertTip",
      flipX: false,
      flipY: true,
    });
  });

  it("calcule le facteur d'échelle et le centrage dans le viewport", () => {
    const fit = computeViewportFit(1048, 548, 480, 480, 48);
    expect(fit.scale).toBeCloseTo(500 / 480);
    expect(fit.x).toBeGreaterThan(200);
    expect(fit.y).toBeCloseTo(24);
  });
});
