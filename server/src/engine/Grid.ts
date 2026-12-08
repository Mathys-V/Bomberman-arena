import * as crypto from 'node:crypto';

/** Taille par défaut de l'arène carrée Bomberman Arena (13x13 cases). */
export const DEFAULT_GRID_SIZE = 13;

/**
 * Grille 2D de l'arène serveur (`0` = vide, `1` = mur incassable, `2` = caisse destructible).
 */
export class Grid {
  readonly width: number;
  readonly height: number;
  private readonly layout: number[][];

  /**
   * Génère une grille de jeu Bomberman (par défaut 13x13).
   *
   * @param width Largeur de la grille en nombre de cases (défaut : 13).
   * @param height Hauteur de la grille en nombre de cases (défaut : 13).
   */
  constructor(width: number = DEFAULT_GRID_SIZE, height: number = DEFAULT_GRID_SIZE) {
    this.width = width;
    this.height = height;
    
    this.layout = Array.from({ length: height }, (_, y) => 
      Array.from({ length: width }, (_, x) => {
        // 1. Murs fixes (1) aux index impairs
        if (x % 2 !== 0 && y % 2 !== 0) {
          return 1;
        }
        
        // 2. Définition des zones de sécurité (les 3 cases dans chaque coin)
        const isTopLeftSafe = (x <= 1 && y === 0) || (x === 0 && y <= 1);
        const isTopRightSafe = (x >= width - 2 && y === 0) || (x === width - 1 && y <= 1);
        const isBottomLeftSafe = (x <= 1 && y === height - 1) || (x === 0 && y >= height - 2);
        const isBottomRightSafe = (x >= width - 2 && y === height - 1) || (x === width - 1 && y >= height - 2);
        
        const isSafeZone = isTopLeftSafe || isTopRightSafe || isBottomLeftSafe || isBottomRightSafe;

        // 3. Si on est dans un spawn, la case reste obligatoirement vide (0)
        if (isSafeZone) {
          return 0;
        }

        // 4. Sur le reste de la carte, 60% de chance d'avoir une caisse (2) via crypto (sécurisé)
        const array = new Uint32Array(1);
        crypto.getRandomValues(array);
        const isUnder60Percent = (array[0] / (0xFFFFFFFF + 1)) < 0.6;
        return isUnder60Percent ? 2 : 0;
      })
    );
  }

  /**
   * Retourne la matrice 2D représentant l'état courant de la grille.
   *
   * @returns Tableau 2D `layout[y][x]` de dimensions `height x width`.
   */
  public getLayout(): number[][] {
    return this.layout;
  }

  /**
   * Indique si une case empêche le déplacement (hors limites, mur fixe ou caisse).
   *
   * @param x Coordonnée horizontale (colonne).
   * @param y Coordonnée verticale (ligne).
   * @returns `true` si la case est bloquante, `false` si elle est praticable.
   */
  public isObstacle(x: number, y: number): boolean {
    // Empêche de sortir des limites du tableau (hors de la carte)
    if (y < 0 || y >= this.layout.length || x < 0 || x >= this.layout[0].length) {
      return true;
    }
    // Considère tout ce qui n'est pas 0 (vide) comme un obstacle
    return this.layout[y][x] !== 0;
  }

  /**
   * Détruit une caisse destructible (`2` -> `0`) aux coordonnées indiquées.
   *
   * @param x Coordonnée horizontale (colonne).
   * @param y Coordonnée verticale (ligne).
   * @returns `true` si une caisse a été détruite, `false` sinon.
   */
  public destroyCrate(x: number, y: number): boolean {
    // Vérification des limites de la grille
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return false;
    }

    // Si c'est une caisse destructible (2), on la détruit (0)
    if (this.layout[y][x] === 2) {
      this.layout[y][x] = 0;
      return true;
    }

    return false;
  }
}