import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import {
  BORDER_THICKNESS,
  createDefaultGrid,
  GRID_HEIGHT,
  GRID_WIDTH,
  normalizePlayerId,
  PLAYER_SLOTS,
  TILE_BREAKABLE,
  TILE_SIZE,
  TILE_SOLID,
} from "../core/ArenaConfig";
import { EventBus } from "../core/EventBus";
import {
  BombExplodedEvent,
  BombPlacedEvent,
  BonusCollectedEvent,
  BonusSpawnedEvent,
  Direction,
  GameStartedEvent,
  GridCoordinate,
  GridUpdateEvent,
  PlayerEliminatedEvent,
  PlayerPositionUpdate,
} from "../types/game";
import {
  buildTileCoordinateSet,
  classifyExplosionTile,
  computeViewportFit,
  FlameTileVisual,
  gridToPixelOffset,
  resolveMoveDirection,
  resolvePlayerPaletteIndex,
} from "./ArenaLogic";
import {
  ArenaAssetUrls,
  loadSpriteAtlas,
  SpriteAtlas,
} from "./SpriteAtlas";

const PLAYER_SCALE = 1.15;
const BASE_MOVE_DURATION_MS = 140;
const PLAYER_FRAME_DURATION_MS = 70;
const PLAYER_IDLE_FRAME = 0;
const WALK_FRAME_SEQUENCE: readonly number[] = [1, 0, 4, 3];
const BOMB_FRAME_DURATION_MS = 180;
const EXPLOSION_DURATION_MS = 380;
const CRATE_CRUMBLE_DURATION_MS = 320;
const DEATH_ANIM_DURATION_MS = 650;

interface QueuedMove {
  readonly x: number;
  readonly y: number;
  readonly direction?: Direction;
}

interface PlayerVisualEntity {
  readonly id: string;
  readonly sprite: Sprite;
  readonly ring: Graphics | null;
  readonly sheet: Record<Direction, readonly Texture[]>;
  readonly moveQueue: QueuedMove[];
  gridX: number;
  gridY: number;
  alive: boolean;
  moving: boolean;
  elapsed: number;
  animationTime: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  direction: Direction;
}

interface BombVisualEntity {
  readonly key: string;
  readonly bombId?: string;
  readonly x: number;
  readonly y: number;
  readonly sprite: Sprite;
  elapsed: number;
}

interface TimedAnimation {
  readonly sprite: Sprite;
  readonly frames: readonly Texture[];
  readonly durationMs: number;
  readonly layer: Container;
  elapsed: number;
}

interface BonusVisualEntity {
  readonly sprite: Sprite;
  readonly baseY: number;
  elapsed: number;
}

/**
 * Moteur de rendu visuel PixiJS strictement découplé de la couche réseau.
 * Consomme uniquement les événements typés publiés sur l'EventBus pour afficher
 * le terrain, les joueurs, les bombes, les explosions, les bonus et les effets.
 */
export class ArenaRenderer {
  private readonly eventBus: EventBus;
  private readonly hostElement: HTMLElement;
  private readonly assetUrls?: ArenaAssetUrls;
  private readonly arenaPixelWidth: number;
  private readonly arenaPixelHeight: number;
  private readonly unsubscribers: Array<() => void>;
  private readonly players: Map<string, PlayerVisualEntity>;
  private readonly crateSprites: Map<string, Sprite>;
  private readonly activeBombs: Map<string, BombVisualEntity>;
  private readonly activeBonuses: Map<string, BonusVisualEntity>;
  private readonly timedAnimations: TimedAnimation[];

  private app: Application | null = null;
  private atlas: SpriteAtlas | null = null;
  private arenaContainer: Container | null = null;
  private floorLayer: Container | null = null;
  private decorLayer: Container | null = null;
  private itemsLayer: Container | null = null;
  private effectsLayer: Container | null = null;
  private playersLayer: Container | null = null;
  private resizeHandler: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private currentGrid: number[][];
  private localPlayerId: string;
  private localMoveDurationMs: number = BASE_MOVE_DURATION_MS;
  private bombVisualSeq: number = 0;
  private destroyed: boolean = false;

  /**
   * Initialise le moteur de rendu sur un conteneur DOM cible.
   *
   * @param hostElement Élément HTML qui recevra le canvas WebGL/Canvas PixiJS.
   * @param eventBus Bus d'événements du jeu.
   * @param localPlayerId Identifiant du joueur contrôlé localement.
   * @param assetUrls URLs des planches graphiques à charger.
   */
  constructor(
    hostElement: HTMLElement,
    eventBus: EventBus,
    localPlayerId: string = "p1",
    assetUrls?: ArenaAssetUrls,
  ) {
    this.hostElement = hostElement;
    this.eventBus = eventBus;
    this.assetUrls = assetUrls;
    this.localPlayerId = normalizePlayerId(localPlayerId);
    this.arenaPixelWidth = (GRID_WIDTH + BORDER_THICKNESS * 2) * TILE_SIZE;
    this.arenaPixelHeight = (GRID_HEIGHT + BORDER_THICKNESS * 2) * TILE_SIZE;
    this.unsubscribers = [];
    this.players = new Map();
    this.crateSprites = new Map();
    this.activeBombs = new Map();
    this.activeBonuses = new Map();
    this.timedAnimations = [];
    this.currentGrid = createDefaultGrid();
  }

  /**
   * Met à jour l'identifiant du joueur local (pour afficher le halo sous ses pieds).
   *
   * @param playerId Identifiant attribué au client local.
   */
  public setLocalPlayerId(playerId: string): void {
    this.localPlayerId = normalizePlayerId(playerId);
  }

  /**
   * Adapte la durée d'interpolation d'un pas du joueur local (ex: bonus Vitesse).
   *
   * @param durationMs Durée d'animation d'une case en millisecondes.
   */
  public setLocalMoveDuration(durationMs: number): void {
    this.localMoveDurationMs = Math.max(70, durationMs);
  }

  /**
   * Applique immédiatement un état initial de partie déjà reçu avant la fin de l'init asynchrone.
   *
   * @param event Événement initial contenant grille et positions de départ.
   */
  public applyInitialState(event: GameStartedEvent): void {
    this.handleGameStarted(event);
  }

  /**
   * Initialise PixiJS, charge les textures et branche les abonnements sur l'EventBus.
   */
  public async init(): Promise<void> {
    this.destroyed = false;
    const app = new Application();
    await app.init({
      resizeTo: this.hostElement,
      background: 0x0d1620,
      antialias: false,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    });

    if (this.destroyed) {
      app.destroy(true, { children: true });
      return;
    }

    this.app = app;
    this.hostElement.replaceChildren(app.canvas);

    this.floorLayer = new Container();
    this.decorLayer = new Container();
    this.itemsLayer = new Container();
    this.effectsLayer = new Container();
    this.playersLayer = new Container();

    this.arenaContainer = new Container();
    this.arenaContainer.addChild(
      this.floorLayer,
      this.decorLayer,
      this.itemsLayer,
      this.effectsLayer,
      this.playersLayer,
    );
    app.stage.addChild(this.arenaContainer);

    const atlas = await loadSpriteAtlas(app, this.assetUrls);
    if (this.destroyed) {
      this.cleanupApp();
      return;
    }
    this.atlas = atlas;

    this.drawFloorAndBorder();
    this.rebuildDecorFromGrid(this.currentGrid);
    this.spawnInitialPlayers(PLAYER_SLOTS.slice(0, 2).map((s) => ({
      playerId: s.id,
      x: s.spawn.x,
      y: s.spawn.y,
      direction: "DOWN" as Direction,
    })));

    this.bindEventListeners();
    app.ticker.add((ticker) => {
      this.tick(ticker.deltaMS);
    });

    this.fitToViewport();
    this.resizeHandler = () => {
      this.fitToViewport();
    };
    window.addEventListener("resize", this.resizeHandler);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => {
        this.fitToViewport();
      });
      this.resizeObserver.observe(this.hostElement);
    }
  }

  /**
   * Adapte la taille de l'arène à la fenêtre courante.
   */
  public fitToViewport(): void {
    if (!this.app || !this.arenaContainer) {
      return;
    }

    const width =
      this.hostElement.clientWidth > 0
        ? this.hostElement.clientWidth
        : window.innerWidth;
    const height =
      this.hostElement.clientHeight > 0
        ? this.hostElement.clientHeight
        : window.innerHeight;
    const fit = computeViewportFit(
      width,
      height,
      this.arenaPixelWidth,
      this.arenaPixelHeight,
      24,
    );

    this.app.renderer.resize(width, height);
    this.arenaContainer.scale.set(fit.scale);
    this.arenaContainer.position.set(fit.x, fit.y);
  }

  /**
   * Abonne le moteur visuel à tous les événements métier de l'EventBus.
   */
  private bindEventListeners(): void {
    this.unsubscribers.push(
      this.eventBus.on("player:moved", (update) => {
        this.handlePlayerMoved(update);
      }),
      this.eventBus.on("player:eliminated", (evt) => {
        this.handlePlayerEliminated(evt);
      }),
      this.eventBus.on("bomb:placed", (evt) => {
        this.handleBombPlaced(evt);
      }),
      this.eventBus.on("bomb:exploded", (evt) => {
        this.handleBombExploded(evt);
      }),
      this.eventBus.on("bonus:spawned", (evt) => {
        this.handleBonusSpawned(evt);
      }),
      this.eventBus.on("bonus:collected", (evt) => {
        this.handleBonusCollected(evt);
      }),
      this.eventBus.on("grid:updated", (evt) => {
        this.handleGridUpdated(evt);
      }),
      this.eventBus.on("game:started", (evt) => {
        this.handleGameStarted(evt);
      }),
    );
  }

  /**
   * Dessine l'herbe de fond (variantes du spritesheet) et la bordure extérieure en pierre.
   */
  private drawFloorAndBorder(): void {
    if (!this.floorLayer || !this.atlas) {
      return;
    }
    this.floorLayer.removeChildren();

    const totalCols = GRID_WIDTH + BORDER_THICKNESS * 2;
    const totalRows = GRID_HEIGHT + BORDER_THICKNESS * 2;
    const grassCount = this.atlas.grassTiles.length;

    for (let gy = -BORDER_THICKNESS; gy < GRID_HEIGHT + BORDER_THICKNESS; gy += 1) {
      for (
        let gx = -BORDER_THICKNESS;
        gx < GRID_WIDTH + BORDER_THICKNESS;
        gx += 1
      ) {
        const isBorder =
          gx < 0 || gy < 0 || gx >= GRID_WIDTH || gy >= GRID_HEIGHT;
        const px = gridToPixelOffset(gx);
        const py = gridToPixelOffset(gy);

        if (isBorder) {
          this.placeTileSprite(this.floorLayer, this.atlas.solidBlock, px, py);
        } else {
          const variant =
            (gx * 5 + gy * 11) % 7 === 0
              ? ((gx + gy) % (grassCount - 1)) + 1
              : 0;
          const tex = this.atlas.grassTiles[variant % grassCount];
          this.placeTileSprite(this.floorLayer, tex, px, py);
        }
      }
    }

    if (totalCols <= 0 || totalRows <= 0) {
      return;
    }
  }

  /**
   * Reconstruit tous les murs fixes et caisses destructibles à partir d'une matrice.
   */
  private rebuildDecorFromGrid(grid: readonly (readonly number[])[]): void {
    if (!this.decorLayer || !this.atlas) {
      return;
    }

    for (const child of this.decorLayer.removeChildren()) {
      child.destroy();
    }
    this.crateSprites.clear();

    for (let y = 0; y < grid.length; y += 1) {
      const row = grid[y];
      for (let x = 0; x < row.length; x += 1) {
        const cell = row[x];
        const px = gridToPixelOffset(x);
        const py = gridToPixelOffset(y);

        if (cell === TILE_SOLID) {
          this.placeTileSprite(this.decorLayer, this.atlas.solidBlock, px, py);
        } else if (cell === TILE_BREAKABLE) {
          const sprite = this.placeTileSprite(
            this.decorLayer,
            this.atlas.crateFrames[0],
            px,
            py,
          );
          this.crateSprites.set(`${x},${y}`, sprite);
        }
      }
    }
  }

  /**
   * Place une tuile carrée alignée sur la grille dans un conteneur donné.
   */
  private placeTileSprite(
    layer: Container,
    texture: Texture,
    px: number,
    py: number,
  ): Sprite {
    const sprite = new Sprite(texture);
    sprite.position.set(px, py);
    sprite.width = TILE_SIZE;
    sprite.height = TILE_SIZE;
    layer.addChild(sprite);
    return sprite;
  }

  /**
   * Crée ou réinitialise les entités joueurs selon les positions de départ fournies.
   */
  private spawnInitialPlayers(
    spawns: readonly PlayerPositionUpdate[],
  ): void {
    if (!this.playersLayer || !this.atlas) {
      return;
    }

    for (const child of this.playersLayer.removeChildren()) {
      child.destroy();
    }
    this.players.clear();

    for (let i = 0; i < spawns.length; i += 1) {
      const spawn = spawns[i];
      this.ensurePlayerEntity(
        spawn.playerId,
        spawn.x,
        spawn.y,
        spawn.direction ?? "DOWN",
        i,
      );
    }
  }

  /**
   * Récupère un joueur existant ou l'instancie dynamiquement s'il rejoint la partie.
   */
  private ensurePlayerEntity(
    rawPlayerId: string,
    x: number,
    y: number,
    direction: Direction = "DOWN",
    slotIndex?: number,
  ): PlayerVisualEntity | null {
    const id = normalizePlayerId(rawPlayerId);
    const existing = this.players.get(id);
    if (existing) {
      return existing;
    }

    if (!this.playersLayer || !this.atlas) {
      return null;
    }

    const isCanonical =
      id === "p1" || id === "p2" || id === "p3" || id === "p4";
    const paletteIdx =
      !isCanonical && slotIndex !== undefined
        ? slotIndex
        : resolvePlayerPaletteIndex(id);
    const sheet =
      this.atlas.playerSheets[paletteIdx % this.atlas.playerSheets.length];
    const spriteSize = TILE_SIZE * PLAYER_SCALE;
    const inset = (spriteSize - TILE_SIZE) / 2;
    const px = gridToPixelOffset(x) - inset;
    const py = gridToPixelOffset(y) - inset;

    const sprite = new Sprite(sheet[direction][PLAYER_IDLE_FRAME]);
    sprite.width = spriteSize;
    sprite.height = spriteSize;
    sprite.position.set(px, py);

    let ring: Graphics | null = null;
    if (id === this.localPlayerId) {
      ring = new Graphics()
        .ellipse(0, 0, TILE_SIZE * 0.36, TILE_SIZE * 0.2)
        .stroke({ width: 2, color: 0x7df9ff, alpha: 0.9 });
      ring.position.set(
        gridToPixelOffset(x) + TILE_SIZE / 2,
        gridToPixelOffset(y) + TILE_SIZE * 0.85,
      );
      this.playersLayer.addChild(ring);
    }

    this.playersLayer.addChild(sprite);

    const entity: PlayerVisualEntity = {
      id,
      sprite,
      ring,
      sheet,
      moveQueue: [],
      gridX: x,
      gridY: y,
      alive: true,
      moving: false,
      elapsed: 0,
      animationTime: 0,
      startX: px,
      startY: py,
      targetX: px,
      targetY: py,
      direction,
    };

    this.players.set(id, entity);
    return entity;
  }

  /**
   * Traite le démarrage officiel d'une partie (`GAME_STARTED`).
   */
  private handleGameStarted(event: GameStartedEvent): void {
    if (event.grid) {
      this.currentGrid = event.grid.map((row) => [...row]);
      this.rebuildDecorFromGrid(this.currentGrid);
    }

    if (event.players.length > 0) {
      this.spawnInitialPlayers(event.players);
    }
  }

  /**
   * Applique une mise à jour complète de la matrice de grille (`GRID_UPDATED`).
   */
  private handleGridUpdated(event: GridUpdateEvent): void {
    this.currentGrid = event.grid.map((row) => [...row]);
    this.rebuildDecorFromGrid(this.currentGrid);
  }

  /**
   * Traite un événement `player:moved` avec mise en file fluide pour ne perdre aucun pas.
   */
  private handlePlayerMoved(update: PlayerPositionUpdate): void {
    const id = normalizePlayerId(update.playerId);
    const slot = PLAYER_SLOTS.find((s) => s.id === id);
    const entity =
      this.players.get(id) ??
      this.ensurePlayerEntity(
        id,
        slot?.spawn.x ?? update.x,
        slot?.spawn.y ?? update.y,
        update.direction,
      );

    if (!entity?.alive) {
      return;
    }

    if (entity.moving) {
      if (entity.moveQueue.length < 2) {
        entity.moveQueue.push({
          x: update.x,
          y: update.y,
          direction: update.direction,
        });
      } else {
        entity.moveQueue[entity.moveQueue.length - 1] = {
          x: update.x,
          y: update.y,
          direction: update.direction,
        };
      }
      return;
    }

    entity.elapsed = 0;
    this.beginMoveSegment(entity, update.x, update.y, update.direction);
  }

  /**
   * Démarre l'interpolation visuelle d'un joueur vers la case cible.
   */
  private beginMoveSegment(
    entity: PlayerVisualEntity,
    targetGridX: number,
    targetGridY: number,
    explicitDir?: Direction,
    carryOverMs: number = 0,
  ): void {
    const direction = resolveMoveDirection(
      entity.gridX,
      entity.gridY,
      targetGridX,
      targetGridY,
      explicitDir,
    );
    const spriteSize = TILE_SIZE * PLAYER_SCALE;
    const inset = (spriteSize - TILE_SIZE) / 2;

    entity.direction = direction;
    entity.startX = entity.sprite.x;
    entity.startY = entity.sprite.y;
    entity.targetX = gridToPixelOffset(targetGridX) - inset;
    entity.targetY = gridToPixelOffset(targetGridY) - inset;
    entity.gridX = targetGridX;
    entity.gridY = targetGridY;
    entity.elapsed = carryOverMs;
    entity.moving = true;
  }

  /**
   * Joue l'animation d'explosion sur un joueur éliminé et masque son sprite.
   */
  private handlePlayerEliminated(event: PlayerEliminatedEvent): void {
    const id = normalizePlayerId(event.playerId);
    const entity = this.players.get(id);
    if (!entity?.alive) {
      return;
    }

    entity.alive = false;
    entity.moving = false;
    entity.moveQueue.length = 0;
    entity.sprite.visible = false;
    if (entity.ring) {
      entity.ring.visible = false;
    }

    const deathX = event.x ?? entity.gridX;
    const deathY = event.y ?? entity.gridY;
    this.spawnDeathEffect(deathX, deathY);
  }

  /**
   * Déclenche le nuage de fumée/feu d'élimination sur une case donnée.
   */
  private spawnDeathEffect(gridX: number, gridY: number): void {
    if (!this.effectsLayer || !this.atlas) {
      return;
    }

    const frames = this.atlas.deathFrames;
    const sprite = new Sprite(frames[0]);
    const size = TILE_SIZE * 1.45;
    const offset = (size - TILE_SIZE) / 2;
    sprite.width = size;
    sprite.height = size;
    sprite.position.set(
      gridToPixelOffset(gridX) - offset,
      gridToPixelOffset(gridY) - offset,
    );
    this.effectsLayer.addChild(sprite);

    this.timedAnimations.push({
      sprite,
      frames,
      durationMs: DEATH_ANIM_DURATION_MS,
      layer: this.effectsLayer,
      elapsed: 0,
    });
  }

  /**
   * Affiche une bombe pulsante à la réception de `bomb:placed`.
   */
  private handleBombPlaced(event: BombPlacedEvent): void {
    if (!this.itemsLayer || !this.atlas) {
      return;
    }

    this.bombVisualSeq += 1;
    const key = event.bombId ?? `coord-${event.x}-${event.y}-${this.bombVisualSeq}`;
    const sprite = new Sprite(this.atlas.bombFrames[0]);
    sprite.anchor.set(0.5);
    sprite.width = TILE_SIZE * 0.9;
    sprite.height = TILE_SIZE * 0.9;
    sprite.position.set(
      gridToPixelOffset(event.x) + TILE_SIZE / 2,
      gridToPixelOffset(event.y) + TILE_SIZE / 2,
    );

    this.itemsLayer.addChild(sprite);
    this.activeBombs.set(key, {
      key,
      bombId: event.bombId,
      x: event.x,
      y: event.y,
      sprite,
      elapsed: 0,
    });
  }

  /**
   * Supprime la bombe explosée, anime les flammes orientées et détruit les caisses impactées.
   */
  private handleBombExploded(event: BombExplodedEvent): void {
    this.removeExplodedBombSprite(event);
    this.spawnFlameCross(event);

    for (const crate of event.destroyedCrates) {
      this.destroyCrateVisual(crate);
    }
  }

  /**
   * Retire du canvas le sprite de la bombe qui vient d'exploser.
   */
  private removeExplodedBombSprite(event: BombExplodedEvent): void {
    if (event.bombId && this.activeBombs.has(event.bombId)) {
      const bomb = this.activeBombs.get(event.bombId)!;
      bomb.sprite.removeFromParent();
      bomb.sprite.destroy();
      this.activeBombs.delete(event.bombId);
      return;
    }

    for (const [key, bomb] of this.activeBombs.entries()) {
      if (bomb.x === event.x && bomb.y === event.y) {
        bomb.sprite.removeFromParent();
        bomb.sprite.destroy();
        this.activeBombs.delete(key);
        return;
      }
    }
  }

  /**
   * Instancie les sprites de flammes en croix sur toutes les cases impactées.
   */
  private spawnFlameCross(event: BombExplodedEvent): void {
    if (!this.effectsLayer || !this.atlas) {
      return;
    }

    const origin: GridCoordinate = { x: event.x, y: event.y };
    const tiles =
      event.affectedTiles.length > 0 ? event.affectedTiles : [origin];
    const tileSet = buildTileCoordinateSet(tiles);

    for (const tile of tiles) {
      const visual = classifyExplosionTile(origin, tile, tileSet);
      const frames = this.selectFlameFrames(visual);
      const sprite = new Sprite(frames[0]);

      sprite.anchor.set(0.5);
      sprite.width = TILE_SIZE;
      sprite.height = TILE_SIZE;
      if (visual.flipX) {
        sprite.scale.x = -Math.abs(sprite.scale.x);
      }
      if (visual.flipY) {
        sprite.scale.y = -Math.abs(sprite.scale.y);
      }
      sprite.position.set(
        gridToPixelOffset(tile.x) + TILE_SIZE / 2,
        gridToPixelOffset(tile.y) + TILE_SIZE / 2,
      );

      this.effectsLayer.addChild(sprite);
      this.timedAnimations.push({
        sprite,
        frames,
        durationMs: EXPLOSION_DURATION_MS,
        layer: this.effectsLayer,
        elapsed: 0,
      });
    }
  }

  /**
   * Sélectionne la série de textures de flammes correspondant au segment géométrique.
   */
  private selectFlameFrames(visual: FlameTileVisual): readonly Texture[] {
    const exp = this.atlas!.explosionFrames;
    switch (visual.kind) {
      case "center":
        return exp.center;
      case "horizMid":
        return exp.horizMid;
      case "horizTip":
        return exp.horizTipLeft;
      case "vertMid":
        return exp.vertMid;
      case "vertTip":
        return exp.vertTipTop;
    }
  }

  /**
   * Supprime une caisse détruite et lance son animation d'effritement en briques.
   */
  private destroyCrateVisual(coord: GridCoordinate): void {
    const key = `${coord.x},${coord.y}`;
    const crateSprite = this.crateSprites.get(key);
    if (crateSprite) {
      crateSprite.removeFromParent();
      crateSprite.destroy();
      this.crateSprites.delete(key);
    }

    if (this.currentGrid[coord.y]?.[coord.x] !== undefined) {
      this.currentGrid[coord.y][coord.x] = 0;
    }

    if (!this.effectsLayer || !this.atlas) {
      return;
    }

    const crumbleFrames = this.atlas.crateFrames.slice(1);
    if (crumbleFrames.length === 0) {
      return;
    }

    const sprite = this.placeTileSprite(
      this.effectsLayer,
      crumbleFrames[0],
      gridToPixelOffset(coord.x),
      gridToPixelOffset(coord.y),
    );

    this.timedAnimations.push({
      sprite,
      frames: crumbleFrames,
      durationMs: CRATE_CRUMBLE_DURATION_MS,
      layer: this.effectsLayer,
      elapsed: 0,
    });
  }

  /**
   * Affiche un bonus flottant sur une case libre après destruction d'une caisse.
   */
  private handleBonusSpawned(event: BonusSpawnedEvent): void {
    if (!this.itemsLayer || !this.atlas) {
      return;
    }

    const texture = this.atlas.bonusTextures[event.type];
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.width = TILE_SIZE * 0.8;
    sprite.height = TILE_SIZE * 0.8;

    const centerX = gridToPixelOffset(event.x) + TILE_SIZE / 2;
    const centerY = gridToPixelOffset(event.y) + TILE_SIZE / 2;
    sprite.position.set(centerX, centerY);

    this.itemsLayer.addChild(sprite);
    this.activeBonuses.set(event.bonusId, {
      sprite,
      baseY: centerY,
      elapsed: 0,
    });
  }

  /**
   * Retire le bonus du sol lorsqu'il est ramassé par un joueur.
   */
  private handleBonusCollected(event: BonusCollectedEvent): void {
    const bonus = this.activeBonuses.get(event.bonusId);
    if (!bonus) {
      return;
    }

    bonus.sprite.removeFromParent();
    bonus.sprite.destroy();
    this.activeBonuses.delete(event.bonusId);
  }

  /**
   * Boucle de mise à jour par frame (animations joueurs, bombes, flammes, bonus).
   *
   * @param deltaMS Temps écoulé depuis la frame précédente en millisecondes.
   */
  private tick(deltaMS: number): void {
    this.updatePlayers(deltaMS);
    this.updateBombs(deltaMS);
    this.updateBonuses(deltaMS);
    this.updateTimedAnimations(deltaMS);
  }

  /**
   * Interpole les déplacements joueurs et gère le chaînage fluide de la file de pas.
   */
  private updatePlayers(deltaMS: number): void {
    const spriteSize = TILE_SIZE * PLAYER_SCALE;
    const inset = (spriteSize - TILE_SIZE) / 2;

    for (const entity of this.players.values()) {
      if (!entity.alive || !entity.moving) {
        continue;
      }

      const durationMs =
        entity.id === this.localPlayerId
          ? this.localMoveDurationMs
          : BASE_MOVE_DURATION_MS;

      entity.elapsed += deltaMS;
      entity.animationTime += deltaMS;

      const progress = Math.min(entity.elapsed / durationMs, 1);
      const curX = entity.startX + (entity.targetX - entity.startX) * progress;
      const curY = entity.startY + (entity.targetY - entity.startY) * progress;
      entity.sprite.position.set(curX, curY);

      if (entity.ring) {
        entity.ring.position.set(
          curX + inset + TILE_SIZE / 2,
          curY + inset + TILE_SIZE * 0.85,
        );
      }

      const dirFrames = entity.sheet[entity.direction];
      const walkIdx =
        Math.floor(entity.animationTime / PLAYER_FRAME_DURATION_MS) %
        WALK_FRAME_SEQUENCE.length;
      const frameCol = WALK_FRAME_SEQUENCE[walkIdx];
      entity.sprite.texture = dirFrames[frameCol] ?? dirFrames[PLAYER_IDLE_FRAME];

      if (progress === 1) {
        const nextStep = entity.moveQueue.shift();
        if (nextStep) {
          const carryOver = Math.min(entity.elapsed - durationMs, durationMs * 0.5);
          this.beginMoveSegment(
            entity,
            nextStep.x,
            nextStep.y,
            nextStep.direction,
            Math.max(0, carryOver),
          );
        } else {
          entity.moving = false;
          entity.elapsed = 0;
          entity.sprite.texture = dirFrames[PLAYER_IDLE_FRAME];
        }
      }
    }
  }

  /**
   * Anime la pulsation des bombes actives posées sur l'arène.
   */
  private updateBombs(deltaMS: number): void {
    if (!this.atlas) {
      return;
    }

    const frames = this.atlas.bombFrames;
    for (const bomb of this.activeBombs.values()) {
      bomb.elapsed += deltaMS;
      const idx =
        Math.floor(bomb.elapsed / BOMB_FRAME_DURATION_MS) % frames.length;
      bomb.sprite.texture = frames[idx];
      const pulse = 1 + Math.sin(bomb.elapsed * 0.012) * 0.06;
      bomb.sprite.width = TILE_SIZE * 0.9 * pulse;
      bomb.sprite.height = TILE_SIZE * 0.9 * pulse;
    }
  }

  /**
   * Fait flotter doucement les bonus au sol pour attirer l'oeil.
   */
  private updateBonuses(deltaMS: number): void {
    for (const bonus of this.activeBonuses.values()) {
      bonus.elapsed += deltaMS;
      bonus.sprite.y = bonus.baseY + Math.sin(bonus.elapsed * 0.005) * 2.5;
    }
  }

  /**
   * Fait progresser et détruit automatiquement les effets ponctuels (flammes, briques, fumées).
   */
  private updateTimedAnimations(deltaMS: number): void {
    for (let i = this.timedAnimations.length - 1; i >= 0; i -= 1) {
      const anim = this.timedAnimations[i];
      anim.elapsed += deltaMS;

      if (anim.elapsed >= anim.durationMs) {
        anim.sprite.removeFromParent();
        anim.sprite.destroy();
        this.timedAnimations.splice(i, 1);
        continue;
      }

      const ratio = anim.elapsed / anim.durationMs;
      const frameIdx = Math.min(
        Math.floor(ratio * anim.frames.length),
        anim.frames.length - 1,
      );
      anim.sprite.texture = anim.frames[frameIdx];
    }
  }

  /**
   * Nettoie l'intégralité des ressources PixiJS et désabonne l'EventBus.
   */
  public destroy(): void {
    this.destroyed = true;
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;

    if (this.resizeHandler) {
      window.removeEventListener("resize", this.resizeHandler);
      this.resizeHandler = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    this.cleanupApp();
  }

  private cleanupApp(): void {
    this.players.clear();
    this.crateSprites.clear();
    this.activeBombs.clear();
    this.activeBonuses.clear();
    this.timedAnimations.length = 0;

    if (this.app) {
      this.app.destroy(true, { children: true });
      this.app = null;
    }
    this.hostElement.replaceChildren();
  }
}
