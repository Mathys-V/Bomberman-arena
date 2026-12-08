import { BonusManager, BonusType } from './Bonus';

describe('BonusManager', () => {
  it('devrait faire apparaître un bonus de manière déterministe via spawnBonus et permettre de le lire', () => {
    const manager = new BonusManager();
    const spawned = manager.spawnBonus(3, 2, 'FIRE_UP');

    expect(spawned).toEqual({
      bonusId: 'bonus-1',
      type: 'FIRE_UP',
      x: 3,
      y: 2
    });
    expect(manager.getAt(3, 2)).toEqual(spawned);
    expect(manager.getAt(0, 0)).toBeNull();
    expect(manager.getAll()).toHaveLength(1);
  });

  it('devrait générer un bonus via trySpawnAt selon la probabilité et le générateur RNG', () => {
    const rolls = [0.1, 0.0, 0.1, 0.5, 0.1, 0.99];
    let idx = 0;
    const manager = new BonusManager(1, () => {
      const value = rolls[idx];
      idx += 1;
      return value;
    });

    const first = manager.trySpawnAt(1, 1);
    const second = manager.trySpawnAt(2, 1);
    const third = manager.trySpawnAt(3, 1);

    expect(first?.type).toBe('FIRE_UP');
    expect(second?.type).toBe('SPEED_UP');
    expect(third?.type).toBe('BOMB_UP');
    expect(manager.getAll()).toHaveLength(3);
  });

  it('ne devrait pas faire apparaître de bonus si la probabilité échoue ou si la case en contient déjà un', () => {
    const neverManager = new BonusManager(0);
    expect(neverManager.trySpawnAt(2, 2)).toBeNull();

    const alwaysManager = new BonusManager(1, () => 0);
    expect(alwaysManager.trySpawnAt(2, 2)).not.toBeNull();
    expect(alwaysManager.trySpawnAt(2, 2)).toBeNull();
  });

  it('devrait ramasser et retirer le bonus de la case via collectAt', () => {
    const manager = new BonusManager();
    const spawned = manager.spawnBonus(4, 5, 'SPEED_UP');

    const collected = manager.collectAt(4, 5);
    expect(collected).toEqual(spawned);
    expect(manager.getAt(4, 5)).toBeNull();
    expect(manager.collectAt(4, 5)).toBeNull();
    expect(manager.getAll()).toHaveLength(0);
  });

  it('devrait vider les bonus et réinitialiser la séquence via clear', () => {
    const manager = new BonusManager();
    manager.spawnBonus(1, 1, 'BOMB_UP');
    manager.clear();

    expect(manager.getAll()).toHaveLength(0);
    const next = manager.spawnBonus(2, 2, 'SKULL');
    expect(next.bonusId).toBe('bonus-1');
  });

  it('devrait fonctionner avec le générateur crypto par défaut', () => {
    const manager = new BonusManager(1);
    const validTypes: BonusType[] = ['FIRE_UP', 'SPEED_UP', 'BOMB_UP'];

    const spawned = manager.trySpawnAt(5, 5);
    expect(spawned).not.toBeNull();
    expect(validTypes).toContain(spawned?.type);
  });
});
