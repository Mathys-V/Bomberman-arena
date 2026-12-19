import { GridCoordinate } from "../types/game";

/**
 * Paramètres canoniques de la grille de jeu Bomberman Arena.
 * Alignés 1:1 avec `server/src/engine/Grid.ts` (13x13 cases jouables, piliers aux coordonnées impaires).
 */
export const GRID_WIDTH = 13;
export const GRID_HEIGHT = 13;
export const TILE_SIZE = 32;
export const BORDER_THICKNESS = 1;

/**
 * Codes de tuiles utilisés dans la matrice de jeu.
 */
export const TILE_EMPTY = 0;
export const TILE_SOLID = 1;
export const TILE_BREAKABLE = 2;

/**
 * Métadonnées visuelles et noms canoniques des emplacements joueurs (2 à 4 joueurs).
 */
export interface PlayerSlotConfig {
  readonly id: string;
  readonly label: string;
  readonly colorHex: string;
  readonly spawn: GridCoordinate;
}

/**
 * Configuration des 4 emplacements de joueurs correspondant aux 4 coins sécurisés de `Grid.ts`.
 */
export const PLAYER_SLOTS: readonly PlayerSlotConfig[] = [
  { id: "p1", label: "J1 Bleu", colorHex: "#4d94ff", spawn: { x: 0, y: 0 } },
  {
    id: "p2",
    label: "J2 Rouge",
    colorHex: "#ff4d5e",
    spawn: { x: GRID_WIDTH - 1, y: GRID_HEIGHT - 1 },
  },
  {
    id: "p3",
    label: "J3 Vert",
    colorHex: "#45d46b",
    spawn: { x: GRID_WIDTH - 1, y: 0 },
  },
  {
    id: "p4",
    label: "J4 Or",
    colorHex: "#ffc83d",
    spawn: { x: 0, y: GRID_HEIGHT - 1 },
  },
];

/**
 * Normalise un identifiant réseau vers l'identifiant canonique (`p1`..`p4`).
 *
 * @param rawId Identifiant brut reçu du réseau.
 * @returns Identifiant normalisé.
 */
export function normalizePlayerId(rawId: string): string {
  switch (rawId) {
    case "player1":
      return "p1";
    case "player2":
      return "p2";
    case "player3":
      return "p3";
    case "player4":
      return "p4";
    default:
      return rawId;
  }
}

/**
 * Indique si une case `(x, y)` appartient aux zones de spawn protégées aux 4 coins.
 *
 * @param x Abscisse sur la grille.
 * @param y Ordonnée sur la grille.
 * @param width Largeur de la grille.
 * @param height Hauteur de la grille.
 * @returns true si la case doit rester libre au démarrage.
 */
export function isSafeCornerTile(
  x: number,
  y: number,
  width: number = GRID_WIDTH,
  height: number = GRID_HEIGHT,
): boolean {
  const topLeft = (x <= 1 && y === 0) || (x === 0 && y <= 1);
  const topRight = (x >= width - 2 && y === 0) || (x === width - 1 && y <= 1);
  const bottomLeft =
    (x <= 1 && y === height - 1) || (x === 0 && y >= height - 2);
  const bottomRight =
    (x >= width - 2 && y === height - 1) ||
    (x === width - 1 && y >= height - 2);

  return topLeft || topRight || bottomLeft || bottomRight;
}

/**
 * Génère une grille Bomberman 13x13 déterministe et équilibrée pour le mode hors-ligne
 * ou avant réception de la carte officielle du serveur.
 *
 * @returns Matrice 2D de tuiles (0: vide, 1: mur fixe, 2: brique destructible).
 */
export function createDefaultGrid(): number[][] {
  const grid: number[][] = [];

  for (let y = 0; y < GRID_HEIGHT; y += 1) {
    const row: number[] = [];
    for (let x = 0; x < GRID_WIDTH; x += 1) {
      if (x % 2 !== 0 && y % 2 !== 0) {
        row.push(TILE_SOLID);
      } else if (isSafeCornerTile(x, y)) {
        row.push(TILE_EMPTY);
      } else {
        const hasCrate = (x * 7 + y * 13) % 5 !== 0;
        row.push(hasCrate ? TILE_BREAKABLE : TILE_EMPTY);
      }
    }
    grid.push(row);
  }

  return grid;
}

/**
 * Représentation chaîne de la carte par défaut pour les composants acceptant `readonly string[]`.
 */
export function gridMatrixToStrings(
  grid: readonly (readonly number[])[],
): string[] {
  return grid.map((row) =>
    row
      .map((cell) => {
        if (cell === TILE_SOLID) {
          return "#";
        }
        if (cell === TILE_BREAKABLE) {
          return "B";
        }
        return ".";
      })
      .join(""),
  );
}
