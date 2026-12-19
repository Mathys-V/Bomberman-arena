import { DEFAULT_GRID_SIZE, Grid } from './Grid';

describe('Game Engine - Grid', () => {
  it('doit initialiser une grille 13x13 par défaut', () => {
    const grid = new Grid();
    expect(grid.width).toBe(DEFAULT_GRID_SIZE);
    expect(grid.height).toBe(DEFAULT_GRID_SIZE);
  });

  it('doit initialiser une grille avec la bonne largeur et hauteur', () => {
    const grid = new Grid(13, 13);
    expect(grid.width).toBe(13);
    expect(grid.height).toBe(13);
  });
});

describe('Grid Generation', () => {
  it('devrait générer une grille 2D correspondant à la largeur et hauteur 13x13', () => {
    const grid = new Grid(13, 13);
    const layout = grid.getLayout();

    expect(layout).toHaveLength(13);
    expect(layout[0]).toHaveLength(13);
  });
});

describe('Wall Generation', () => {
  it('devrait placer des murs fixes (1) aux coordonnées impaires', () => {
    const grid = new Grid(13, 13);
    const layout = grid.getLayout();

    expect(layout[1][1]).toBe(1);
    expect(layout[1][3]).toBe(1);
    expect(layout[3][1]).toBe(1);
  });

  it('devrait placer des murs destructibles (2) aléatoirement en gardant les spawns libres (0)', () => {
    const grid = new Grid(13, 13);
    const layout = grid.getLayout();

    // Les 3 cases du coin supérieur gauche (spawn du joueur 1) doivent être vides
    expect(layout[0][0]).toBe(0);
    expect(layout[0][1]).toBe(0);
    expect(layout[1][0]).toBe(0);

    // Vérifie qu'il y a au moins une caisse (2) générée sur le reste de la carte
    const hasBox = layout.some((row) => row.includes(2));
    expect(hasBox).toBe(true);
  });
});

describe('Grid Obstacle Detection & Crate Destruction', () => {
  it('devrait identifier correctement les obstacles et les limites', () => {
    const grid = new Grid(13, 13);

    // Hors limites
    expect(grid.isObstacle(-1, 0)).toBe(true);
    expect(grid.isObstacle(0, -1)).toBe(true);
    expect(grid.isObstacle(13, 0)).toBe(true);
    expect(grid.isObstacle(0, 13)).toBe(true);

    // Murs fixes
    expect(grid.isObstacle(1, 1)).toBe(true);

    // Case de départ libre (spawn 0,0)
    expect(grid.isObstacle(0, 0)).toBe(false);
  });

  it('devrait détruire une caisse valide et ignorer les cases hors limites ou sans caisse', () => {
    const grid = new Grid(13, 13);
    const layout = grid.getLayout();
    layout[2][3] = 2;

    expect(grid.destroyCrate(3, 2)).toBe(true);
    expect(grid.getLayout()[2][3]).toBe(0);
    expect(grid.destroyCrate(3, 2)).toBe(false);
    expect(grid.destroyCrate(-1, 0)).toBe(false);
    expect(grid.destroyCrate(13, 0)).toBe(false);
  });
});
