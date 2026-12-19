import { Grid } from './Grid';
import { BonusType } from '../entities/Bonus';

export const DEFAULT_PLAYER_BOMB_RADIUS = 2;
export const DEFAULT_PLAYER_MAX_BOMBS = 1;
export const DEFAULT_PLAYER_SPEED = 1;

const MAX_BOMB_RADIUS = 5;
const MIN_BOMB_RADIUS = 1;
const MAX_BOMBS = 5;
const MAX_SPEED = 3;

/**
 * Entité représentant un joueur sur la grille serveur et ses statistiques actives.
 */
export class Player {
  public isAlive = true;
  public bombRadius: number = DEFAULT_PLAYER_BOMB_RADIUS;
  public maxBombs: number = DEFAULT_PLAYER_MAX_BOMBS;
  public speed: number = DEFAULT_PLAYER_SPEED;

  /**
   * Initialise un joueur vivant aux coordonnées de départ spécifiées.
   *
   * @param x Coordonnée horizontale initiale.
   * @param y Coordonnée verticale initiale.
   */
  constructor(public x: number, public y: number) {}

  /**
   * Élimine le joueur suite à une explosion.
   */
  public eliminate(): void {
    this.isAlive = false;
  }

  /**
   * Déplace le joueur d'une case dans la direction demandée si elle est libre et le joueur vivant.
   *
   * @param direction Direction de déplacement.
   * @param grid Grille de jeu pour valider les collisions.
   */
  public move(direction: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT', grid: Grid): void {
    if (!this.isAlive) {
      return;
    }

    let nextX = this.x;
    let nextY = this.y;

    switch (direction) {
      case 'UP': nextY -= 1; break;
      case 'DOWN': nextY += 1; break;
      case 'LEFT': nextX -= 1; break;
      case 'RIGHT': nextX += 1; break;
    }

    // Le joueur ne se déplace que si la case cible n'est pas un obstacle
    if (!grid.isObstacle(nextX, nextY)) {
      this.x = nextX;
      this.y = nextY;
    }
  }

  /**
   * Applique l'effet d'un bonus ramassé sur les statistiques du joueur.
   *
   * @param type Type du bonus ramassé.
   */
  public applyBonus(type: BonusType): void {
    if (!this.isAlive) {
      return;
    }

    switch (type) {
      case 'FIRE_UP':
        this.bombRadius = Math.min(this.bombRadius + 1, MAX_BOMB_RADIUS);
        break;
      case 'BOMB_UP':
        this.maxBombs = Math.min(this.maxBombs + 1, MAX_BOMBS);
        break;
      case 'SPEED_UP':
        this.speed = Math.min(this.speed + 1, MAX_SPEED);
        break;
      case 'SKULL':
        this.bombRadius = Math.max(this.bombRadius - 1, MIN_BOMB_RADIUS);
        break;
    }
  }
}
