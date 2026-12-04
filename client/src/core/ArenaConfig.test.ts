import {
  BORDER_THICKNESS,
  createDefaultGrid,
  GRID_HEIGHT,
  GRID_WIDTH,
  gridMatrixToStrings,
  isSafeCornerTile,
  normalizePlayerId,
  PLAYER_SLOTS,
  TILE_BREAKABLE,
  TILE_EMPTY,
  TILE_SOLID,
} from "./ArenaConfig";

describe("ArenaConfig", () => {
  it("définit une grille standard 13x13 et 4 emplacements de joueurs", () => {
    expect(GRID_WIDTH).toBe(13);
    expect(GRID_HEIGHT).toBe(13);
    expect(BORDER_THICKNESS).toBe(1);
    expect(PLAYER_SLOTS).toHaveLength(4);
  });

  it("normalise les identifiants player1..player4 vers p1..p4", () => {
    expect(normalizePlayerId("player1")).toBe("p1");
    expect(normalizePlayerId("player2")).toBe("p2");
    expect(normalizePlayerId("player3")).toBe("p3");
    expect(normalizePlayerId("player4")).toBe("p4");
    expect(normalizePlayerId("custom-id")).toBe("custom-id");
  });

  it("identifie correctement les 4 coins sécurisés de spawn", () => {
    expect(isSafeCornerTile(0, 0)).toBe(true);
    expect(isSafeCornerTile(1, 0)).toBe(true);
    expect(isSafeCornerTile(0, 1)).toBe(true);
    expect(isSafeCornerTile(12, 12)).toBe(true);
    expect(isSafeCornerTile(12, 0)).toBe(true);
    expect(isSafeCornerTile(0, 12)).toBe(true);
    expect(isSafeCornerTile(6, 6)).toBe(false);
  });

  it("génère une grille 13x13 valide alignée avec les piliers impairs du serveur", () => {
    const grid = createDefaultGrid();
    expect(grid).toHaveLength(GRID_HEIGHT);
    expect(grid[0]).toHaveLength(GRID_WIDTH);

    // Les cases impaires sont des piliers fixes (1)
    expect(grid[1][1]).toBe(TILE_SOLID);
    expect(grid[3][5]).toBe(TILE_SOLID);

    // Les 4 coins de spawn sont libres (0)
    expect(grid[0][0]).toBe(TILE_EMPTY);
    expect(grid[1][0]).toBe(TILE_EMPTY);
    expect(grid[0][1]).toBe(TILE_EMPTY);
    expect(grid[12][12]).toBe(TILE_EMPTY);

    // Au moins une caisse destructible existe
    const hasCrate = grid.some((row) => row.includes(TILE_BREAKABLE));
    expect(hasCrate).toBe(true);
  });

  it("convertit proprement une matrice numérique en chaînes lisibles par le Mock", () => {
    const strings = gridMatrixToStrings([
      [TILE_EMPTY, TILE_SOLID, TILE_BREAKABLE],
      [TILE_SOLID, TILE_BREAKABLE, TILE_EMPTY],
    ]);
    expect(strings).toEqual([".#B", "#B."]);
  });
});
