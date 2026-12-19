import {
  BORDER_THICKNESS,
  normalizePlayerId,
  TILE_SIZE,
} from "../core/ArenaConfig";
import { Direction, GridCoordinate } from "../types/game";

/**
 * Type géométrique d'une tuile d'explosion en croix.
 */
export type FlameSegmentKind =
  | "center"
  | "horizMid"
  | "horizTip"
  | "vertMid"
  | "vertTip";

/**
 * Description d'orientation et de type d'une flamme pour une case donnée.
 */
export interface FlameTileVisual {
  readonly kind: FlameSegmentKind;
  readonly flipX: boolean;
  readonly flipY: boolean;
}

/**
 * Calcule la position en pixels (bord supérieur gauche) d'une coordonnée de grille
 * en tenant compte de la bordure murale périphérique.
 *
 * @param gridCoord Coordonnée logique sur la grille (0..12).
 * @param tileSize Taille d'une tuile en pixels (défaut : TILE_SIZE).
 * @param borderTiles Épaisseur de la bordure en nombre de tuiles (défaut : BORDER_THICKNESS).
 * @returns Position X ou Y en pixels dans le repère de l'arène.
 */
export function gridToPixelOffset(
  gridCoord: number,
  tileSize: number = TILE_SIZE,
  borderTiles: number = BORDER_THICKNESS,
): number {
  return (gridCoord + borderTiles) * tileSize;
}

/**
 * Détermine la direction d'un déplacement à partir des coordonnées ou d'une direction explicite.
 *
 * @param fromX Ancienne abscisse.
 * @param fromY Ancienne ordonnée.
 * @param toX Nouvelle abscisse.
 * @param toY Nouvelle ordonnée.
 * @param explicit Direction explicitement fournie par le réseau.
 * @returns Direction résolue.
 */
export function resolveMoveDirection(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  explicit?: Direction,
): Direction {
  if (explicit) {
    return explicit;
  }
  if (toX > fromX) {
    return "RIGHT";
  }
  if (toX < fromX) {
    return "LEFT";
  }
  if (toY > fromY) {
    return "DOWN";
  }
  return "UP";
}

/**
 * Attribue de manière déterministe un index de palette joueur (0 à 3) à un identifiant.
 *
 * @param rawPlayerId Identifiant joueur brut.
 * @returns Index entre 0 et 3 (0=Bleu, 1=Rouge, 2=Vert, 3=Or).
 */
export function resolvePlayerPaletteIndex(rawPlayerId: string): number {
  const id = normalizePlayerId(rawPlayerId);
  if (id === "p1") return 0;
  if (id === "p2") return 1;
  if (id === "p3") return 2;
  if (id === "p4") return 3;

  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + (id.codePointAt(i) ?? 0)) % 4;
  }
  return Math.abs(hash) % 4;
}

/**
 * Détermine si la case `(x, y)` contient une coordonnée présente dans un ensemble donné.
 */
function hasTileCoordinate(
  tileSet: ReadonlySet<string>,
  x: number,
  y: number,
): boolean {
  return tileSet.has(`${x},${y}`);
}

/**
 * Construit un ensemble de clés `"x,y"` pour une recherche en temps constant.
 *
 * @param tiles Liste des coordonnées touchées.
 * @returns Ensemble de clés textuelles.
 */
export function buildTileCoordinateSet(
  tiles: readonly GridCoordinate[],
): Set<string> {
  const set = new Set<string>();
  for (const tile of tiles) {
    set.add(`${tile.x},${tile.y}`);
  }
  return set;
}

/**
 * Détermine l'orientation et le type de segment de flamme pour une case d'explosion.
 *
 * @param origin Centre de la bombe ayant explosé.
 * @param tile Case touchée à classifier.
 * @param tileSet Ensemble de toutes les cases touchées par cette explosion.
 * @returns Type et inversion horizontale/verticale du sprite de flamme.
 */
export function classifyExplosionTile(
  origin: GridCoordinate,
  tile: GridCoordinate,
  tileSet: ReadonlySet<string>,
): FlameTileVisual {
  if (tile.x === origin.x && tile.y === origin.y) {
    return { kind: "center", flipX: false, flipY: false };
  }

  if (tile.y === origin.y) {
    const stepX = tile.x > origin.x ? 1 : -1;
    const continues = hasTileCoordinate(tileSet, tile.x + stepX, tile.y);
    return {
      kind: continues ? "horizMid" : "horizTip",
      flipX: stepX > 0 && !continues,
      flipY: false,
    };
  }

  const stepY = tile.y > origin.y ? 1 : -1;
  const continues = hasTileCoordinate(tileSet, tile.x, tile.y + stepY);
  return {
    kind: continues ? "vertMid" : "vertTip",
    flipX: false,
    flipY: stepY > 0 && !continues,
  };
}

/**
 * Calcule le facteur d'échelle optimal de l'arène pour tenir dans le viewport tout en conservant le ratio.
 *
 * @param viewportWidth Largeur disponible en pixels.
 * @param viewportHeight Hauteur disponible en pixels.
 * @param arenaPixelWidth Largeur native de l'arène en pixels.
 * @param arenaPixelHeight Hauteur native de l'arène en pixels.
 * @param padding Marge minimale autour de l'arène.
 * @returns Facteur d'échelle et position centrée `(x, y)`.
 */
export function computeViewportFit(
  viewportWidth: number,
  viewportHeight: number,
  arenaPixelWidth: number,
  arenaPixelHeight: number,
  padding: number = 48,
): { readonly scale: number; readonly x: number; readonly y: number } {
  const usableWidth = Math.max(viewportWidth - padding, TILE_SIZE);
  const usableHeight = Math.max(viewportHeight - padding, TILE_SIZE);
  const scale = Math.min(
    usableWidth / arenaPixelWidth,
    usableHeight / arenaPixelHeight,
  );

  return {
    scale,
    x: (viewportWidth - arenaPixelWidth * scale) / 2,
    y: (viewportHeight - arenaPixelHeight * scale) / 2,
  };
}
