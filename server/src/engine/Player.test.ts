import { Player } from './Player';
import { Grid } from './Grid';

describe('Player', () => {
  // Création d'une fausse grille pour isoler le test du joueur
  const mockGrid = {
    isObstacle: (x: number, y: number) => {
      // Obstacle en (1, 0) et (0, -1)
      return (x === 1 && y === 0) || (x === 0 && y === -1);
    }
  } as unknown as Grid;

  it('devrait instancier le joueur aux coordonnées de départ', () => {
    const player = new Player(0, 0);
    expect(player.x).toBe(0);
    expect(player.y).toBe(0);
  });

  it('devrait se déplacer à droite si la case est libre', () => {
    const player = new Player(0, 1);
    player.move('RIGHT', mockGrid);
    expect(player.x).toBe(1);
    expect(player.y).toBe(1);
  });

  it('devrait se déplacer en haut si la case est libre', () => {
    const player = new Player(0, 2);
    player.move('UP', mockGrid);
    expect(player.x).toBe(0);
    expect(player.y).toBe(1);
  });

  it('devrait se déplacer en bas si la case est libre', () => {
    const player = new Player(0, 2);
    player.move('DOWN', mockGrid);
    expect(player.x).toBe(0);
    expect(player.y).toBe(3);
  });

  it('devrait se déplacer à gauche si la case est libre', () => {
    const player = new Player(2, 2);
    player.move('LEFT', mockGrid);
    expect(player.x).toBe(1);
    expect(player.y).toBe(2);
  });

  it('ne devrait pas traverser les murs', () => {
    const player = new Player(0, 0);
    player.move('RIGHT', mockGrid);
    expect(player.x).toBe(0);
    expect(player.y).toBe(0);

    player.move('UP', mockGrid);
    expect(player.x).toBe(0);
    expect(player.y).toBe(0);
  });

  it('devrait initialiser les statistiques par défaut et appliquer les bonus avec plafonds', () => {
    const player = new Player(0, 0);
    expect(player.bombRadius).toBe(2);
    expect(player.maxBombs).toBe(1);
    expect(player.speed).toBe(1);

    // FIRE_UP plafonné à 5
    player.applyBonus('FIRE_UP');
    expect(player.bombRadius).toBe(3);
    player.applyBonus('FIRE_UP');
    player.applyBonus('FIRE_UP');
    player.applyBonus('FIRE_UP');
    expect(player.bombRadius).toBe(5);

    // BOMB_UP plafonné à 5
    for (let i = 0; i < 6; i += 1) {
      player.applyBonus('BOMB_UP');
    }
    expect(player.maxBombs).toBe(5);

    // SPEED_UP plafonné à 3
    player.applyBonus('SPEED_UP');
    expect(player.speed).toBe(2);
    player.applyBonus('SPEED_UP');
    player.applyBonus('SPEED_UP');
    expect(player.speed).toBe(3);

    // SKULL réduit bombRadius avec plancher à 1
    for (let i = 0; i < 10; i += 1) {
      player.applyBonus('SKULL');
    }
    expect(player.bombRadius).toBe(1);
  });

  it('ne devrait plus bouger ni appliquer de bonus après eliminate()', () => {
    const player = new Player(0, 1);
    expect(player.isAlive).toBe(true);

    player.eliminate();
    expect(player.isAlive).toBe(false);

    player.move('RIGHT', mockGrid);
    expect(player.x).toBe(0);
    expect(player.y).toBe(1);

    player.applyBonus('FIRE_UP');
    expect(player.bombRadius).toBe(2);
  });
});
