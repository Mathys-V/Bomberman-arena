import { Direction, GridCoordinate } from "../types/game";

/**
 * Offsets unitaires des 4 directions cardinales.
 */
export const CARDINAL_DIRECTIONS: readonly {
  readonly dir: Direction;
  readonly dx: number;
  readonly dy: number;
}[] = [
  { dir: "UP", dx: 0, dy: -1 },
  { dir: "DOWN", dx: 0, dy: 1 },
  { dir: "LEFT", dx: -1, dy: 0 },
  { dir: "RIGHT", dx: 1, dy: 0 },
];

/**
 * Représentation simplifiée d'une bombe active pour l'évaluation de danger.
 */
export interface BombHazard {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/**
 * Représentation complète de l'état de l'arène vu par un bot.
 */
export interface BotWorldState {
  readonly map: readonly (readonly string[])[];
  readonly bombs: readonly BombHazard[];
  readonly bonuses: readonly GridCoordinate[];
  readonly enemies: readonly GridCoordinate[];
}

/**
 * Décision prise par l'IA d'un bot pour un tour de simulation.
 */
export interface BotDecision {
  readonly move: Direction | null;
  readonly placeBomb: boolean;
}

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

/**
 * Vérifie si une case est libre pour le passage (case vide `.` sans bombe posée).
 */
export function isWalkableCell(
  map: readonly (readonly string[])[],
  bombKeys: ReadonlySet<string>,
  x: number,
  y: number,
): boolean {
  const row = map[y];
  if (!row) {
    return false;
  }
  if (row[x] !== ".") {
    return false;
  }
  return !bombKeys.has(keyOf(x, y));
}

/**
 * Calcule l'ensemble des cases menacées par l'explosion en croix des bombes actives.
 *
 * @param map Carte courante (`#`: mur, `B`: caisse, `.`: libre).
 * @param bombs Liste des bombes actives ou hypothétiques.
 * @returns Ensemble de clés `"x,y"` dangereuses.
 */
export function computeDangerSet(
  map: readonly (readonly string[])[],
  bombs: readonly BombHazard[],
): Set<string> {
  const danger = new Set<string>();

  for (const bomb of bombs) {
    danger.add(keyOf(bomb.x, bomb.y));
    for (const { dx, dy } of CARDINAL_DIRECTIONS) {
      for (let step = 1; step <= bomb.radius; step += 1) {
        const cx = bomb.x + dx * step;
        const cy = bomb.y + dy * step;
        const cell = map[cy]?.[cx];
        if (!cell || cell === "#") {
          break;
        }
        danger.add(keyOf(cx, cy));
        if (cell === "B") {
          break;
        }
      }
    }
  }

  return danger;
}

/**
 * Indique si une cible `(tx, ty)` est dans la ligne de souffle directe d'une bombe
 * placée en `(ox, oy)` de rayon `radius` (sans mur ni caisse entre les deux).
 */
function hasClearBlastLine(
  map: readonly (readonly string[])[],
  ox: number,
  oy: number,
  tx: number,
  ty: number,
  radius: number,
): boolean {
  if (ox !== tx && oy !== ty) {
    return false;
  }
  const dist = Math.abs(ox - tx) + Math.abs(oy - ty);
  if (dist === 0 || dist > radius) {
    return false;
  }

  const stepX = Math.sign(tx - ox);
  const stepY = Math.sign(ty - oy);
  for (let i = 1; i < dist; i += 1) {
    const cell = map[oy + stepY * i]?.[ox + stepX * i];
    if (!cell || cell !== ".") {
      return false;
    }
  }
  return true;
}

interface BfsNode {
  readonly x: number;
  readonly y: number;
  readonly firstDir: Direction | null;
  readonly depth: number;
}

/**
 * Explore les 4 voisins directs d'un nœud BFS, retourne la direction initiale
 * si un objectif est atteint ou empile les cases suivantes.
 */
function expandBfsNeighbors(
  current: BfsNode,
  visited: Set<string>,
  queue: BfsNode[],
  canStep: (x: number, y: number) => boolean,
  isGoal: (x: number, y: number) => boolean,
): Direction | null {
  for (const { dir, dx, dy } of CARDINAL_DIRECTIONS) {
    const nx = current.x + dx;
    const ny = current.y + dy;
    const nKey = keyOf(nx, ny);
    if (visited.has(nKey) || !canStep(nx, ny)) {
      continue;
    }
    const firstDir = current.firstDir ?? dir;
    if (isGoal(nx, ny)) {
      return firstDir;
    }
    visited.add(nKey);
    queue.push({
      x: nx,
      y: ny,
      firstDir,
      depth: current.depth + 1,
    });
  }
  return null;
}

/**
 * Recherche par parcours en largeur (BFS) le premier pas vers la case valide
 * la plus proche satisfaisant le prédicat `isGoal`.
 */
function findFirstStepBfs(
  startX: number,
  startY: number,
  maxDepth: number,
  canStep: (x: number, y: number) => boolean,
  isGoal: (x: number, y: number) => boolean,
): Direction | null {
  const visited = new Set<string>([keyOf(startX, startY)]);
  const queue: BfsNode[] = [
    { x: startX, y: startY, firstDir: null, depth: 0 },
  ];

  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;

    if (current.depth >= maxDepth) {
      continue;
    }

    const foundDir = expandBfsNeighbors(
      current,
      visited,
      queue,
      canStep,
      isGoal,
    );
    if (foundDir) {
      return foundDir;
    }
  }

  return null;
}

/**
 * Vérifie s'il existe une case sûre accessible depuis `(x, y)` en ajoutant
 * une bombe hypothétique à cet emplacement.
 */
function canEscapeIfBombPlaced(
  pos: GridCoordinate,
  bombRadius: number,
  world: BotWorldState,
  bombKeys: ReadonlySet<string>,
): boolean {
  const simulatedBombs = [
    ...world.bombs,
    { x: pos.x, y: pos.y, radius: bombRadius },
  ];
  const simulatedDanger = computeDangerSet(world.map, simulatedBombs);
  const escapeDir = findFirstStepBfs(
    pos.x,
    pos.y,
    5,
    (x, y) => isWalkableCell(world.map, bombKeys, x, y),
    (x, y) => !simulatedDanger.has(keyOf(x, y)),
  );
  return escapeDir !== null;
}

/**
 * Vérifie si poser une bombe ici toucherait une caisse ou un ennemi.
 */
function hasValidBombTarget(
  pos: GridCoordinate,
  bombRadius: number,
  world: BotWorldState,
): boolean {
  for (const enemy of world.enemies) {
    if (
      hasClearBlastLine(world.map, pos.x, pos.y, enemy.x, enemy.y, bombRadius)
    ) {
      return true;
    }
  }

  for (const { dx, dy } of CARDINAL_DIRECTIONS) {
    for (let step = 1; step <= Math.min(2, bombRadius); step += 1) {
      const cx = pos.x + dx * step;
      const cy = pos.y + dy * step;
      const cell = world.map[cy]?.[cx];
      if (!cell || cell === "#") {
        break;
      }
      if (cell === "B") {
        return true;
      }
    }
  }

  return false;
}

/**
 * Vérifie si une case vide `(x, y)` touche orthogonalement une caisse destructible `B`.
 */
function isAdjacentToCrate(
  map: readonly (readonly string[])[],
  x: number,
  y: number,
): boolean {
  return CARDINAL_DIRECTIONS.some(
    ({ dx, dy }) => map[y + dy]?.[x + dx] === "B",
  );
}

/**
 * Calcule la meilleure action tactique (fuite, pose de bombe, collecte ou chasse)
 * pour un bot à la position `pos`.
 *
 * @param pos Position courante du bot.
 * @param bombRadius Portée des bombes du bot.
 * @param canDropBomb Indique si le bot dispose d'une bombe disponible.
 * @param lastPos Case précédente pour limiter les allers-retours inutiles.
 * @param world État instantané de l'arène.
 * @returns Décision contenant l'éventuelle pose de bombe et le déplacement.
 */
export function decideBotAction(
  pos: GridCoordinate,
  bombRadius: number,
  canDropBomb: boolean,
  lastPos: GridCoordinate | null,
  world: BotWorldState,
): BotDecision {
  const bombKeys = new Set(world.bombs.map((b) => keyOf(b.x, b.y)));
  const danger = computeDangerSet(world.map, world.bombs);
  const currentInDanger = danger.has(keyOf(pos.x, pos.y));

  // 1. Priorité absolue : fuir une zone d'explosion active
  if (currentInDanger) {
    const safeEscape = findFirstStepBfs(
      pos.x,
      pos.y,
      6,
      (x, y) => isWalkableCell(world.map, bombKeys, x, y),
      (x, y) => !danger.has(keyOf(x, y)),
    );
    if (safeEscape) {
      return { move: safeEscape, placeBomb: false };
    }

    const anyStep = CARDINAL_DIRECTIONS.find(({ dx, dy }) =>
      isWalkableCell(world.map, bombKeys, pos.x + dx, pos.y + dy),
    );
    return { move: anyStep?.dir ?? null, placeBomb: false };
  }

  // 2. Opportunité offensive : poser une bombe uniquement si une fuite sûre existe
  if (
    canDropBomb &&
    hasValidBombTarget(pos, bombRadius, world) &&
    canEscapeIfBombPlaced(pos, bombRadius, world, bombKeys)
  ) {
    return { move: null, placeBomb: true };
  }

  const canSafeStep = (x: number, y: number): boolean =>
    isWalkableCell(world.map, bombKeys, x, y) && !danger.has(keyOf(x, y));

  // 3. Collecter un bonus proche sans entrer dans une zone dangereuse
  const bonusSet = new Set(world.bonuses.map((b) => keyOf(b.x, b.y)));
  if (bonusSet.size > 0) {
    const bonusDir = findFirstStepBfs(pos.x, pos.y, 7, canSafeStep, (x, y) =>
      bonusSet.has(keyOf(x, y)),
    );
    if (bonusDir) {
      return { move: bonusDir, placeBomb: false };
    }
  }

  // 4. Se rapprocher d'un adversaire ou d'une caisse destructible
  const enemyAdjacentSet = new Set<string>();
  for (const enemy of world.enemies) {
    for (const { dx, dy } of CARDINAL_DIRECTIONS) {
      enemyAdjacentSet.add(keyOf(enemy.x + dx, enemy.y + dy));
    }
  }

  const huntDir = findFirstStepBfs(
    pos.x,
    pos.y,
    10,
    canSafeStep,
    (x, y) =>
      enemyAdjacentSet.has(keyOf(x, y)) || isAdjacentToCrate(world.map, x, y),
  );
  if (huntDir) {
    return { move: huntDir, placeBomb: false };
  }

  // 5. Exploration sûre en évitant de revenir immédiatement sur la case précédente
  const safeMoves = CARDINAL_DIRECTIONS.filter(({ dx, dy }) =>
    canSafeStep(pos.x + dx, pos.y + dy),
  );
  if (safeMoves.length === 0) {
    return { move: null, placeBomb: false };
  }

  const nonBacktrack = safeMoves.find(
    ({ dx, dy }) => pos.x + dx !== lastPos?.x || pos.y + dy !== lastPos?.y,
  );
  const chosen = nonBacktrack ?? safeMoves[0];
  return { move: chosen.dir, placeBomb: false };
}
