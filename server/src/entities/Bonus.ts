import * as crypto from 'node:crypto';

/**
 * Types de bonus disponibles dans l'arène (alignés avec le protocole client).
 */
export type BonusType = 'BOMB_UP' | 'FIRE_UP' | 'SPEED_UP' | 'SKULL';

/**
 * Représentation d'un bonus posé sur une case libre de la grille.
 */
export interface BonusItem {
  readonly bonusId: string;
  readonly type: BonusType;
  readonly x: number;
  readonly y: number;
}

/** Probabilité par défaut (40 %) qu'une caisse détruite fasse apparaître un bonus. */
export const DEFAULT_BONUS_DROP_CHANCE = 0.4;

const SPAWNABLE_BONUS_TYPES: readonly BonusType[] = [
  'FIRE_UP',
  'SPEED_UP',
  'BOMB_UP'
];

/**
 * Génère un nombre flottant aléatoire sécurisé dans [0, 1[ via node:crypto.
 */
function cryptoRandomUnit(): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0] / (0xffffffff + 1);
}

/**
 * Gestionnaire des bonus actifs sur l'arène serveur.
 * Gère l'apparition aléatoire à la destruction des caisses et le ramassage par les joueurs.
 */
export class BonusManager {
  private readonly activeBonuses: Map<string, BonusItem> = new Map();
  private readonly dropChance: number;
  private readonly rng: () => number;
  private bonusSequence = 0;

  /**
   * Initialise le gestionnaire de bonus.
   *
   * @param dropChance Probabilité d'apparition d'un bonus sur une caisse détruite (défaut : 0.4).
   * @param rng Générateur aléatoire dans [0, 1[ (défaut : crypto sécurisé).
   */
  constructor(
    dropChance: number = DEFAULT_BONUS_DROP_CHANCE,
    rng: () => number = cryptoRandomUnit
  ) {
    this.dropChance = dropChance;
    this.rng = rng;
  }

  private static toKey(x: number, y: number): string {
    return `${x},${y}`;
  }

  /**
   * Fait apparaître de manière déterministe un bonus d'un type donné sur la case (x, y).
   *
   * @param x Coordonnée X sur la grille.
   * @param y Coordonnée Y sur la grille.
   * @param type Type du bonus à placer.
   * @returns Le bonus créé.
   */
  public spawnBonus(x: number, y: number, type: BonusType): BonusItem {
    this.bonusSequence += 1;
    const item: BonusItem = {
      bonusId: `bonus-${this.bonusSequence}`,
      type,
      x,
      y
    };
    this.activeBonuses.set(BonusManager.toKey(x, y), item);
    return item;
  }

  /**
   * Tente de faire apparaître un bonus aléatoire sur une case où une caisse vient d'être détruite.
   *
   * @param x Coordonnée X de la caisse détruite.
   * @param y Coordonnée Y de la caisse détruite.
   * @returns Le bonus apparu, ou null si aucun bonus n'a été généré.
   */
  public trySpawnAt(x: number, y: number): BonusItem | null {
    if (this.activeBonuses.has(BonusManager.toKey(x, y))) {
      return null;
    }

    if (this.rng() >= this.dropChance) {
      return null;
    }

    const typeIndex = Math.min(
      Math.floor(this.rng() * SPAWNABLE_BONUS_TYPES.length),
      SPAWNABLE_BONUS_TYPES.length - 1
    );
    return this.spawnBonus(x, y, SPAWNABLE_BONUS_TYPES[typeIndex]);
  }

  /**
   * Ramasse et retire le bonus éventuellement présent aux coordonnées (x, y).
   *
   * @param x Coordonnée X du joueur.
   * @param y Coordonnée Y du joueur.
   * @returns Le bonus ramassé, ou null si la case n'en contient pas.
   */
  public collectAt(x: number, y: number): BonusItem | null {
    const key = BonusManager.toKey(x, y);
    const existing = this.activeBonuses.get(key);
    if (!existing) {
      return null;
    }

    this.activeBonuses.delete(key);
    return existing;
  }

  /**
   * Retourne le bonus actuellement présent sur la case (x, y) sans le retirer.
   *
   * @param x Coordonnée X.
   * @param y Coordonnée Y.
   * @returns Le bonus présent ou null.
   */
  public getAt(x: number, y: number): BonusItem | null {
    return this.activeBonuses.get(BonusManager.toKey(x, y)) ?? null;
  }

  /**
   * Retourne la liste de tous les bonus actifs sur l'arène.
   */
  public getAll(): BonusItem[] {
    return Array.from(this.activeBonuses.values());
  }

  /**
   * Supprime tous les bonus actifs et réinitialise le compteur d'identifiants.
   */
  public clear(): void {
    this.activeBonuses.clear();
    this.bonusSequence = 0;
  }
}
