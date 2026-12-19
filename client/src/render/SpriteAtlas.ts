import { Application, Assets, Graphics, Rectangle, Texture } from "pixi.js";
import { BonusType, Direction } from "../types/game";

/**
 * Ensemble structuré de toutes les textures découpées nécessaires au rendu de l'arène.
 */
export interface SpriteAtlas {
  readonly grassTiles: readonly Texture[];
  readonly solidBlock: Texture;
  readonly crateFrames: readonly Texture[];
  readonly bombFrames: readonly Texture[];
  readonly explosionFrames: {
    readonly center: readonly Texture[];
    readonly horizMid: readonly Texture[];
    readonly horizTipLeft: readonly Texture[];
    readonly vertMid: readonly Texture[];
    readonly vertTipTop: readonly Texture[];
  };
  readonly deathFrames: readonly Texture[];
  readonly bonusTextures: Readonly<Record<BonusType, Texture>>;
  readonly playerSheets: readonly Readonly<Record<Direction, readonly Texture[]>>[];
}

const BOMBERMAN_DIRECTIONS: readonly Direction[] = [
  "UP",
  "RIGHT",
  "DOWN",
  "LEFT",
];

/**
 * Découpe une sous-région rectangulaire d'une texture source en conservant le pixel-art net.
 *
 * @param texture Texture source complète.
 * @param x Abscisse du coin supérieur gauche en pixels.
 * @param y Ordonnée du coin supérieur gauche en pixels.
 * @param width Largeur de la vignette.
 * @param height Hauteur de la vignette.
 * @returns Nouvelle texture découpée.
 */
export function cropTexture(
  texture: Texture,
  x: number,
  y: number,
  width: number,
  height: number,
): Texture {
  texture.source.scaleMode = "nearest";
  return new Texture({
    source: texture.source,
    frame: new Rectangle(x, y, width, height),
  });
}

/**
 * Découpe la planche d'un personnage Bomberman (`224x128` = 7 colonnes x 4 directions).
 */
function slicePlayerSheet(
  sheet: Texture,
): Record<Direction, readonly Texture[]> {
  const frameSize = 32;
  const cols = 7;
  const map: Record<Direction, Texture[]> = {
    UP: [],
    RIGHT: [],
    DOWN: [],
    LEFT: [],
  };

  for (let row = 0; row < BOMBERMAN_DIRECTIONS.length; row += 1) {
    const dir = BOMBERMAN_DIRECTIONS[row];
    for (let col = 0; col < cols; col += 1) {
      map[dir].push(
        cropTexture(
          sheet,
          col * frameSize,
          row * frameSize,
          frameSize,
          frameSize,
        ),
      );
    }
  }

  return map;
}

/**
 * Découpe une bande horizontale de vignettes carrées ou rectangulaires.
 */
function sliceHorizontalStrip(
  sheet: Texture,
  count: number,
  frameWidth: number,
  frameHeight: number,
  rowOffsetY: number = 0,
): Texture[] {
  const frames: Texture[] = [];
  for (let i = 0; i < count; i += 1) {
    frames.push(
      cropTexture(sheet, i * frameWidth, rowOffsetY, frameWidth, frameHeight),
    );
  }
  return frames;
}

/**
 * Génère une texture unie de secours en cas d'indisponibilité d'un asset.
 */
function createSolidFallback(app: Application, color: number): Texture {
  const graphic = new Graphics().rect(0, 0, 16, 16).fill(color);
  return app.renderer.generateTexture({ target: graphic });
}

/**
 * Génère un atlas complet de secours purement géométrique (mode dégradé / headless).
 *
 * @param app Instance de l'application PixiJS.
 * @returns Atlas de textures généré dynamiquement.
 */
export function createFallbackAtlas(app: Application): SpriteAtlas {
  const grass = createSolidFallback(app, 0x62a83c);
  const solid = createSolidFallback(app, 0x434a54);
  const crate = createSolidFallback(app, 0xb8582c);
  const bomb = createSolidFallback(app, 0x253878);
  const flame = createSolidFallback(app, 0xffaa1d);
  const puff = createSolidFallback(app, 0xffd24d);
  const bonus = createSolidFallback(app, 0x2ca84a);

  const playerColors = [0x3d8bff, 0xe83b46, 0x28c76f, 0xffc425];
  const playerSheets = playerColors.map((col) => {
    const tex = createSolidFallback(app, col);
    const frames = [tex, tex, tex, tex, tex, tex, tex];
    return {
      UP: frames,
      RIGHT: frames,
      DOWN: frames,
      LEFT: frames,
    };
  });

  return {
    grassTiles: [grass],
    solidBlock: solid,
    crateFrames: [crate, puff, puff, puff, puff],
    bombFrames: [bomb, bomb, bomb],
    explosionFrames: {
      center: [flame, flame, flame, flame],
      horizMid: [flame, flame, flame, flame],
      horizTipLeft: [flame, flame, flame, flame],
      vertMid: [flame, flame, flame, flame],
      vertTipTop: [flame, flame, flame, flame],
    },
    deathFrames: [puff, puff, puff],
    bonusTextures: {
      BOMB_UP: bonus,
      FIRE_UP: bonus,
      SPEED_UP: bonus,
      SKULL: bonus,
    },
    playerSheets,
  };
}

/**
 * URL des planches de sprites nécessaires au chargement de l'atlas.
 */
export interface ArenaAssetUrls {
  readonly grass: string;
  readonly solidBlock: string;
  readonly crateSheet: string;
  readonly bombSheet: string;
  readonly explosionSheet: string;
  readonly deathSheet: string;
  readonly bonusSheet: string;
  readonly players: readonly [string, string, string, string];
}

/**
 * Charge l'ensemble des planches PNG et retourne l'atlas découpé.
 * Bascule automatiquement sur des textures de secours si les URLs sont absentes ou en échec.
 *
 * @param app Instance PixiJS initialisée.
 * @param urls URLs résolues par le bundler (Vite/Tauri).
 * @returns Promesse résolue avec l'atlas prêt à l'emploi.
 */
export async function loadSpriteAtlas(
  app: Application,
  urls?: ArenaAssetUrls,
): Promise<SpriteAtlas> {
  if (!urls) {
    return createFallbackAtlas(app);
  }

  try {
    const [
      grassTex,
      solidTex,
      crateTex,
      bombTex,
      explosionTex,
      deathTex,
      bonusTex,
      p1Tex,
      p2Tex,
      p3Tex,
      p4Tex,
    ] = await Promise.all([
      Assets.load<Texture>(urls.grass),
      Assets.load<Texture>(urls.solidBlock),
      Assets.load<Texture>(urls.crateSheet),
      Assets.load<Texture>(urls.bombSheet),
      Assets.load<Texture>(urls.explosionSheet),
      Assets.load<Texture>(urls.deathSheet),
      Assets.load<Texture>(urls.bonusSheet),
      Assets.load<Texture>(urls.players[0]),
      Assets.load<Texture>(urls.players[1]),
      Assets.load<Texture>(urls.players[2]),
      Assets.load<Texture>(urls.players[3]),
    ]);

    solidTex.source.scaleMode = "nearest";

    const grassTiles = [
      cropTexture(grassTex, 48, 16, 16, 16),
      cropTexture(grassTex, 48, 0, 16, 16),
      cropTexture(grassTex, 64, 0, 16, 16),
      cropTexture(grassTex, 64, 16, 16, 16),
      cropTexture(grassTex, 80, 0, 16, 16),
      cropTexture(grassTex, 80, 32, 16, 16),
    ];

    return {
      grassTiles,
      solidBlock: solidTex,
      crateFrames: sliceHorizontalStrip(crateTex, 5, 24, 24, 0),
      bombFrames: sliceHorizontalStrip(bombTex, 3, 20, 20, 0),
      explosionFrames: {
        center: sliceHorizontalStrip(explosionTex, 4, 20, 20, 0),
        horizMid: sliceHorizontalStrip(explosionTex, 4, 20, 20, 20),
        horizTipLeft: sliceHorizontalStrip(explosionTex, 4, 20, 20, 40),
        vertMid: sliceHorizontalStrip(explosionTex, 4, 20, 20, 60),
        vertTipTop: sliceHorizontalStrip(explosionTex, 4, 20, 20, 80),
      },
      deathFrames: sliceHorizontalStrip(deathTex, 9, 50, 50, 0),
      bonusTextures: {
        BOMB_UP: cropTexture(bonusTex, 0, 0, 40, 40),
        FIRE_UP: cropTexture(bonusTex, 40, 0, 40, 40),
        SPEED_UP: cropTexture(bonusTex, 80, 0, 40, 40),
        SKULL: cropTexture(bonusTex, 120, 0, 40, 40),
      },
      playerSheets: [
        slicePlayerSheet(p1Tex),
        slicePlayerSheet(p2Tex),
        slicePlayerSheet(p3Tex),
        slicePlayerSheet(p4Tex),
      ],
    };
  } catch (error) {
    console.warn("Chargement complet des assets impossible, mode secours :", error);
    return createFallbackAtlas(app);
  }
}
