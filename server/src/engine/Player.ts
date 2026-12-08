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
  public bombRadius: number = DEFAULT_PLAYER_BOMB_RADIUS;
  public maxBombs: number = DEFAULT_PLAYER_MAX_BOMBS;
  public speed: number = DEFAULT_PLAYER_SPEED;

  constructor(public x: number, public y: number) {}

  /**
   * Déplace le joueur d'une case dans la direction demandée si elle est libre.
   *
   * @param direction Direction de déplacement.
   * @param grid Grille de jeu pour valider les collisions.
   */
  public move(direction: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT', grid: Grid): void {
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
