/**
 * Types, interfaces et parseurs de validation pour le protocole Bomberman Arena.
 * Conforme aux règles d'architecture et de typage strict (zéro any).
 */

/**
 * Directions de déplacement autorisées sur la grille.
 */
export type Direction = "UP" | "DOWN" | "LEFT" | "RIGHT";

/**
 * Types d'actions émises par le client vers le serveur ou le mock.
 */
export type ActionType =
  | "PLAYER_MOVE"
  | "PLACE_BOMB"
  | "JOIN_LOBBY"
  | "PLAYER_READY"
  | "START_GAME"
  | "SET_BOT_COUNT"
  | "USE_BONUS";

/**
 * Types de bonus / power-ups disponibles dans l'arène.
 */
export type BonusType = "BOMB_UP" | "FIRE_UP" | "SPEED_UP" | "SKULL";

/**
 * Coordonnées (x, y) d'une case sur la grille de l'arène.
 */
export interface GridCoordinate {
  readonly x: number;
  readonly y: number;
}

/**
 * Données décrivant la position d'un joueur sur la grille.
 */
export interface PlayerPositionUpdate {
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
  readonly direction?: Direction;
}

/**
 * Données décrivant la pose d'une bombe sur la grille.
 */
export interface BombPlacedEvent {
  readonly bombId?: string;
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
  readonly radius?: number;
}

/**
 * Données décrivant l'explosion d'une bombe et les cases impactées.
 */
export interface BombExplodedEvent {
  readonly bombId?: string;
  readonly x: number;
  readonly y: number;
  readonly affectedTiles: readonly GridCoordinate[];
  readonly destroyedCrates: readonly GridCoordinate[];
}

/**
 * Données décrivant une mise à jour de la grille de jeu (0: vide, 1: mur, 2: caisse).
 */
export interface GridUpdateEvent {
  readonly grid: readonly (readonly number[])[];
}

/**
 * Données décrivant l'apparition d'un bonus sur une case libre.
 */
export interface BonusSpawnedEvent {
  readonly bonusId: string;
  readonly type: BonusType;
  readonly x: number;
  readonly y: number;
}

/**
 * Données décrivant le ramassage d'un bonus par un joueur.
 */
export interface BonusCollectedEvent {
  readonly bonusId: string;
  readonly playerId: string;
  readonly type: BonusType;
  readonly slot?: number;
  readonly x?: number;
  readonly y?: number;
}

/**
 * Données décrivant l'activation d'un bonus de l'inventaire d'un joueur.
 */
export interface BonusActivatedEvent {
  readonly playerId: string;
  readonly slot: number;
  readonly type: BonusType;
}

/**
 * Données décrivant l'élimination d'un joueur par une explosion.
 */
export interface PlayerEliminatedEvent {
  readonly playerId: string;
  readonly x?: number;
  readonly y?: number;
  readonly byPlayerId?: string;
}

/**
 * Informations sur un joueur présent dans le lobby.
 */
export interface LobbyPlayerInfo {
  readonly id: string;
  readonly name: string;
  readonly ready: boolean;
}

/**
 * Données décrivant l'état courant du lobby d'attente.
 */
export interface LobbyUpdateEvent {
  readonly lobbyId: string;
  readonly status: string;
  readonly players: readonly LobbyPlayerInfo[];
}

/**
 * Données décrivant le lancement officiel d'une partie.
 */
export interface GameStartedEvent {
  readonly lobbyId: string;
  readonly players: readonly PlayerPositionUpdate[];
  readonly grid?: readonly (readonly number[])[];
}

/**
 * Données décrivant une erreur applicative renvoyée par le serveur.
 */
export interface ServerErrorEvent {
  readonly code: string;
  readonly message: string;
}

/**
 * Données décrivant la fin d'une partie.
 */
export interface GameOverEvent {
  readonly winnerId: string | null;
  readonly reason?: string;
}

/**
 * Structure de message envoyée au serveur, supportant à la fois
 * le contrat type/payload (docs) et event/data (serveur).
 */
export interface GameMessage {
  readonly type: ActionType;
  readonly payload: {
    readonly direction?: Direction;
    readonly playerName?: string;
    readonly ready?: boolean;
    readonly botCount?: number;
    readonly slot?: number;
  };
  readonly event?: ActionType;
  readonly data?: {
    readonly direction?: Direction;
    readonly playerName?: string;
    readonly name?: string;
    readonly playerId?: string;
    readonly ready?: boolean;
    readonly botCount?: number;
    readonly slot?: number;
    readonly x?: number;
    readonly y?: number;
  };
}

/**
 * Enveloppe interne extraite d'un message brut serveur.
 */
interface ExtractedEnvelope {
  readonly eventName: string;
  readonly content: Record<string, unknown>;
}

/**
 * Vérifie si une valeur est un objet dictionnaire non nul.
 *
 * @param value Valeur inconnue à vérifier.
 * @returns true si value est un objet non nul.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Extrait l'objet de données contenu dans le message (data ou payload).
 *
 * @param record Objet message brut sous forme de dictionnaire.
 * @returns Le sous-objet contenant les paramètres de l'action ou null.
 */
function extractPayloadRecord(
  record: Record<string, unknown>,
): Record<string, unknown> | null {
  if (isRecord(record.data)) {
    return record.data;
  }
  if (isRecord(record.payload)) {
    return record.payload;
  }
  return null;
}

/**
 * Extrait le nom d'événement et le contenu d'une trame brute JSON.
 *
 * @param raw Donnée brute reçue du réseau.
 * @returns L'enveloppe extraite ou null si la structure est invalide.
 */
function extractEnvelope(raw: unknown): ExtractedEnvelope | null {
  if (!isRecord(raw)) {
    return null;
  }

  let eventName: string | null = null;
  if (typeof raw.event === "string") {
    eventName = raw.event;
  } else if (typeof raw.type === "string") {
    eventName = raw.type;
  }

  if (!eventName) {
    return null;
  }

  const content = extractPayloadRecord(raw);
  if (!content) {
    return null;
  }

  return { eventName, content };
}

/**
 * Vérifie si une valeur est une coordonnée de grille valide `{ x: number, y: number }`.
 *
 * @param value Valeur inconnue à tester.
 * @returns true si la valeur est une GridCoordinate valide.
 */
export function isGridCoordinate(value: unknown): value is GridCoordinate {
  return (
    isRecord(value) &&
    typeof value.x === "number" &&
    typeof value.y === "number"
  );
}

/**
 * Filtre et convertit un tableau inconnu en liste de coordonnées de grille valides.
 *
 * @param value Valeur inconnue censée être un tableau de coordonnées.
 * @returns Tableau de GridCoordinate valides.
 */
function parseCoordinateList(value: unknown): GridCoordinate[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: GridCoordinate[] = [];
  for (const item of value) {
    if (isGridCoordinate(item)) {
      result.push({ x: item.x, y: item.y });
    }
  }
  return result;
}

/**
 * Vérifie si une chaîne est une direction valide.
 *
 * @param value Valeur inconnue à tester.
 * @returns true si la valeur est une Direction.
 */
export function isDirection(value: unknown): value is Direction {
  return (
    typeof value === "string" &&
    (value === "UP" || value === "DOWN" || value === "LEFT" || value === "RIGHT")
  );
}

/**
 * Vérifie si une valeur correspond à un type de bonus reconnu.
 *
 * @param value Valeur inconnue à tester.
 * @returns true si la valeur est un BonusType valide.
 */
export function isBonusType(value: unknown): value is BonusType {
  return (
    typeof value === "string" &&
    (value === "BOMB_UP" ||
      value === "FIRE_UP" ||
      value === "SPEED_UP" ||
      value === "SKULL")
  );
}

/**
 * Extrait une chaîne non vide ou retourne une valeur par défaut.
 *
 * @param value Valeur inconnue.
 * @param fallback Valeur de repli.
 * @returns La chaîne valide ou fallback.
 */
function readNonEmptyString(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  return fallback;
}

/**
 * Extrait une chaîne optionnelle non vide.
 *
 * @param value Valeur inconnue.
 * @returns La chaîne si non vide, sinon undefined.
 */
function readOptionalString(value: unknown): string | undefined {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  return undefined;
}

/**
 * Vérifie qu'une valeur représente une matrice numérique 2D valide.
 *
 * @param value Valeur inconnue à vérifier.
 * @returns Matrice numérique copiée ou null si invalide.
 */
export function normalizeGridMatrix(rawGrid: unknown): number[][] | null {
  if (!Array.isArray(rawGrid) || rawGrid.length === 0) {
    return null;
  }

  const matrix: number[][] = [];
  for (const row of rawGrid) {
    if (!Array.isArray(row) || row.length === 0) {
      return null;
    }

    const parsedRow: number[] = [];
    for (const cell of row) {
      if (typeof cell !== "number" || !Number.isFinite(cell)) {
        return null;
      }
      parsedRow.push(cell);
    }
    matrix.push(parsedRow);
  }

  return matrix;
}

/**
 * Analyse et extrait un événement de mise à jour de position depuis un message brut inconnu.
 * Gère de façon transparente les formats `{ event, data }` et `{ type, payload }`.
 *
 * @param raw Données brutes reçues du WebSocket ou du mock.
 * @returns Un objet PlayerPositionUpdate typé ou null si non valide.
 */
export function parsePositionUpdated(raw: unknown): PlayerPositionUpdate | null {
  const envelope = extractEnvelope(raw);
  if (envelope?.eventName !== "POSITION_UPDATED") {
    return null;
  }

  const { content } = envelope;
  if (typeof content.x !== "number" || typeof content.y !== "number") {
    return null;
  }

  const playerId = readNonEmptyString(content.playerId, "p1");
  const direction = isDirection(content.direction) ? content.direction : undefined;

  return {
    playerId,
    x: content.x,
    y: content.y,
    direction,
  };
}

/**
 * Analyse et extrait un événement de pose de bombe (`BOMB_PLACED`).
 *
 * @param raw Données brutes reçues du réseau.
 * @returns Un objet BombPlacedEvent typé ou null si non valide.
 */
export function parseBombPlaced(raw: unknown): BombPlacedEvent | null {
  const envelope = extractEnvelope(raw);
  if (envelope?.eventName !== "BOMB_PLACED") {
    return null;
  }

  const { content } = envelope;
  if (typeof content.x !== "number" || typeof content.y !== "number") {
    return null;
  }

  const playerId = readNonEmptyString(content.playerId, "p1");
  const bombId = readOptionalString(content.bombId);
  const radius = typeof content.radius === "number" ? content.radius : undefined;

  return {
    bombId,
    playerId,
    x: content.x,
    y: content.y,
    radius,
  };
}

/**
 * Analyse et extrait un événement d'explosion de bombe (`BOMB_EXPLODED`).
 *
 * @param raw Données brutes reçues du réseau.
 * @returns Un objet BombExplodedEvent typé ou null si non valide.
 */
export function parseBombExploded(raw: unknown): BombExplodedEvent | null {
  const envelope = extractEnvelope(raw);
  if (envelope?.eventName !== "BOMB_EXPLODED") {
    return null;
  }

  const { content } = envelope;
  if (typeof content.x !== "number" || typeof content.y !== "number") {
    return null;
  }

  const bombId = readOptionalString(content.bombId);

  return {
    bombId,
    x: content.x,
    y: content.y,
    affectedTiles: parseCoordinateList(content.affectedTiles),
    destroyedCrates: parseCoordinateList(content.destroyedCrates),
  };
}

/**
 * Analyse et extrait une mise à jour de grille (`GRID_UPDATED` ou `GAME_STATE`).
 *
 * @param raw Données brutes reçues du réseau.
 * @returns Un objet GridUpdateEvent typé ou null si non valide.
 */
export function parseGridUpdated(raw: unknown): GridUpdateEvent | null {
  const envelope = extractEnvelope(raw);
  if (
    !envelope ||
    (envelope.eventName !== "GRID_UPDATED" && envelope.eventName !== "GAME_STATE")
  ) {
    return null;
  }

  const grid = normalizeGridMatrix(envelope.content.grid);
  if (!grid) {
    return null;
  }

  return { grid };
}

/**
 * Analyse et extrait un événement d'apparition de bonus (`BONUS_SPAWNED`).
 *
 * @param raw Données brutes reçues du réseau.
 * @returns Un objet BonusSpawnedEvent typé ou null si non valide.
 */
export function parseBonusSpawned(raw: unknown): BonusSpawnedEvent | null {
  const envelope = extractEnvelope(raw);
  if (envelope?.eventName !== "BONUS_SPAWNED") {
    return null;
  }

  const { content } = envelope;
  if (
    !isBonusType(content.type) ||
    typeof content.x !== "number" ||
    typeof content.y !== "number"
  ) {
    return null;
  }

  const bonusId = readNonEmptyString(
    content.bonusId,
    `bonus-${content.x}-${content.y}`,
  );

  return {
    bonusId,
    type: content.type,
    x: content.x,
    y: content.y,
  };
}

/**
 * Analyse et extrait un événement de ramassage de bonus (`BONUS_COLLECTED`).
 *
 * @param raw Données brutes reçues du réseau.
 * @returns Un objet BonusCollectedEvent typé ou null si non valide.
 */
export function parseBonusCollected(raw: unknown): BonusCollectedEvent | null {
  const envelope = extractEnvelope(raw);
  if (envelope?.eventName !== "BONUS_COLLECTED") {
    return null;
  }

  const { content } = envelope;
  if (!isBonusType(content.type) || typeof content.playerId !== "string") {
    return null;
  }

  return {
    bonusId: readNonEmptyString(content.bonusId, "bonus"),
    playerId: content.playerId,
    type: content.type,
    ...(typeof content.slot === "number" &&
    Number.isInteger(content.slot) &&
    content.slot > 0
      ? { slot: content.slot }
      : {}),
    x: typeof content.x === "number" ? content.x : undefined,
    y: typeof content.y === "number" ? content.y : undefined,
  };
}

/**
 * Analyse l'activation d'un bonus d'inventaire (`BONUS_ACTIVATED`).
 */
export function parseBonusActivated(raw: unknown): BonusActivatedEvent | null {
  const envelope = extractEnvelope(raw);
  if (envelope?.eventName !== "BONUS_ACTIVATED") {
    return null;
  }

  const { content } = envelope;
  if (
    !isBonusType(content.type) ||
    typeof content.playerId !== "string" ||
    typeof content.slot !== "number" ||
    !Number.isInteger(content.slot) ||
    content.slot < 1
  ) {
    return null;
  }

  return {
    playerId: content.playerId,
    slot: content.slot,
    type: content.type,
  };
}

/**
 * Analyse et extrait un événement d'élimination d'un joueur (`PLAYER_ELIMINATED`).
 *
 * @param raw Données brutes reçues du réseau.
 * @returns Un objet PlayerEliminatedEvent typé ou null si non valide.
 */
export function parsePlayerEliminated(
  raw: unknown,
): PlayerEliminatedEvent | null {
  const envelope = extractEnvelope(raw);
  if (envelope?.eventName !== "PLAYER_ELIMINATED") {
    return null;
  }

  const { content } = envelope;
  const playerId = readOptionalString(content.playerId);
  if (!playerId) {
    return null;
  }

  return {
    playerId,
    x: typeof content.x === "number" ? content.x : undefined,
    y: typeof content.y === "number" ? content.y : undefined,
    byPlayerId: readOptionalString(content.byPlayerId),
  };
}

/**
 * Analyse un élément de la liste des joueurs du lobby.
 *
 * @param value Élément brut du tableau players.
 * @returns Un objet LobbyPlayerInfo ou null si invalide.
 */
function parseLobbyPlayer(value: unknown): LobbyPlayerInfo | null {
  if (!isRecord(value)) {
    return null;
  }
  if (typeof value.id !== "string" || typeof value.name !== "string") {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    ready: Boolean(value.ready),
  };
}

/**
 * Analyse et extrait une mise à jour du lobby (`LOBBY_UPDATED` ou `LOBBY_UPDATE`).
 *
 * @param raw Données brutes reçues du réseau.
 * @returns Un objet LobbyUpdateEvent typé ou null si non valide.
 */
export function parseLobbyUpdated(raw: unknown): LobbyUpdateEvent | null {
  const envelope = extractEnvelope(raw);
  if (
    !envelope ||
    (envelope.eventName !== "LOBBY_UPDATED" &&
      envelope.eventName !== "LOBBY_UPDATE")
  ) {
    return null;
  }

  const { content } = envelope;
  const players: LobbyPlayerInfo[] = [];
  if (Array.isArray(content.players)) {
    for (const entry of content.players) {
      const parsed = parseLobbyPlayer(entry);
      if (parsed) {
        players.push(parsed);
      }
    }
  }

  return {
    lobbyId: readNonEmptyString(content.lobbyId, "default_room"),
    status: readNonEmptyString(content.status, "waiting"),
    players,
  };
}

/**
 * Analyse un élément de position initiale d'un joueur au lancement de partie.
 *
 * @param value Élément brut du tableau players.
 * @returns Un objet PlayerPositionUpdate ou null si invalide.
 */
function parseSpawnPosition(value: unknown): PlayerPositionUpdate | null {
  if (
    !isRecord(value) ||
    typeof value.x !== "number" ||
    typeof value.y !== "number"
  ) {
    return null;
  }
  const playerId =
    readOptionalString(value.playerId) ?? readOptionalString(value.id);
  if (!playerId) {
    return null;
  }
  const direction = isDirection(value.direction) ? value.direction : undefined;
  return {
    playerId,
    x: value.x,
    y: value.y,
    direction,
  };
}

/**
 * Analyse et extrait l'événement de lancement de partie (`GAME_STARTED` ou `GAME_STATE`).
 *
 * @param raw Données brutes reçues du réseau.
 * @returns Un objet GameStartedEvent typé ou null si non valide.
 */
export function parseGameStarted(raw: unknown): GameStartedEvent | null {
  const envelope = extractEnvelope(raw);
  if (
    !envelope ||
    (envelope.eventName !== "GAME_STARTED" &&
      envelope.eventName !== "GAME_STATE")
  ) {
    return null;
  }

  const { content } = envelope;
  const players: PlayerPositionUpdate[] = [];
  if (Array.isArray(content.players)) {
    for (const entry of content.players) {
      const spawn = parseSpawnPosition(entry);
      if (spawn) {
        players.push(spawn);
      }
    }
  }

  const grid = normalizeGridMatrix(content.grid) ?? undefined;

  return {
    lobbyId: readNonEmptyString(content.lobbyId, "default_room"),
    players,
    grid,
  };
}

/**
 * Analyse et extrait une erreur explicite envoyée par le serveur (`ERROR`).
 *
 * @param raw Données brutes reçues du réseau.
 * @returns Un objet ServerErrorEvent typé ou null si non valide.
 */
export function parseServerError(raw: unknown): ServerErrorEvent | null {
  const envelope = extractEnvelope(raw);
  if (envelope?.eventName !== "ERROR") {
    return null;
  }

  const { content } = envelope;
  return {
    code: readNonEmptyString(content.code, "SERVER_ERROR"),
    message: readNonEmptyString(content.message, "Erreur serveur inconnue."),
  };
}

/**
 * Analyse et extrait un événement de fin de partie (`GAME_OVER`).
 *
 * @param raw Données brutes reçues du réseau.
 * @returns Un objet GameOverEvent typé ou null si non valide.
 */
export function parseGameOver(raw: unknown): GameOverEvent | null {
  const envelope = extractEnvelope(raw);
  if (envelope?.eventName !== "GAME_OVER") {
    return null;
  }

  const { content } = envelope;
  const winnerId = readOptionalString(content.winnerId) ?? null;
  const reason = readOptionalString(content.reason);

  return {
    winnerId,
    reason,
  };
}
