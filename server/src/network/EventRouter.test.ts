// server/src/network/EventRouter.test.ts
import { EventRouter, LobbyPlayer, ServerMessage } from './EventRouter';
import { Grid } from '../engine/Grid';
import { BonusManager } from '../entities/Bonus';

describe('EventRouter (WebSocket Logic)', () => {
  beforeEach(() => {
    EventRouter.reset();
    // Grille déterministe pour isoler chaque test et éviter tout effet de bord
    const deterministicGrid = new Grid(13, 13);
    const layout = deterministicGrid.getLayout();
    layout[3][1] = 0;
    layout[3][2] = 0;
    EventRouter.setGrid(deterministicGrid);
  });

  afterEach(() => {
    EventRouter.setGrid(new Grid(13, 13));
  });

  it('doit traiter correctement l événement JOIN_LOBBY', () => {
    const raw = JSON.stringify({
      event: 'JOIN_LOBBY',
      data: { lobbyId: 'room_123', playerId: 'p1', name: 'Player' }
    });

    const response = EventRouter.handleMessage(raw);

    expect(response).not.toBeNull();
    expect(response?.event).toBe('LOBBY_UPDATED');

    const data = response?.data as {
      lobbyId: string;
      status: string;
      players: LobbyPlayer[];
    };

    expect(data.lobbyId).toBe('room_123');
    expect(data.status).toBe('waiting');
    expect(data.players).toHaveLength(1);
    expect(data.players[0].name).toBe('Player');
    expect(data.players[0].ready).toBe(false);
    expect(data.players[0].x).toBe(0);
    expect(data.players[0].y).toBe(0);
  });

  it('doit appliquer les valeurs par défaut pour JOIN_LOBBY si data est incomplet', () => {
    const raw = JSON.stringify({
      event: 'JOIN_LOBBY',
      data: {}
    });

    const response = EventRouter.handleMessage(raw);

    expect(response).not.toBeNull();
    expect(response?.event).toBe('LOBBY_UPDATED');

    const data = response?.data as {
      lobbyId: string;
      players: LobbyPlayer[];
    };

    expect(data.lobbyId).toBe('default_room');
    expect(data.players[0].id).toBe('unknown');
    expect(data.players[0].name).toBe('Player');
  });

  it('doit maintenir la liste des joueurs jusqu à 4 et refuser le 5e joueur', () => {
    for (let i = 1; i <= 4; i++) {
      const res = EventRouter.handleMessage(
        JSON.stringify({
          event: 'JOIN_LOBBY',
          data: { lobbyId: 'arena_1', playerId: `p${i}`, name: `Joueur ${i}` }
        })
      );
      expect(res?.event).toBe('LOBBY_UPDATED');
      const data = res?.data as { players: LobbyPlayer[] };
      expect(data.players).toHaveLength(i);
    }

    const fifth = EventRouter.handleMessage(
      JSON.stringify({
        event: 'JOIN_LOBBY',
        data: { lobbyId: 'arena_1', playerId: 'p5', name: 'Joueur 5' }
      })
    );
    expect(fifth?.event).toBe('ERROR');
    expect((fifth?.data as { code: string }).code).toBe('LOBBY_FULL');
  });

  it('doit mettre à jour le statut ready via PLAYER_READY et rejeter un joueur inconnu', () => {
    EventRouter.handleMessage(
      JSON.stringify({ event: 'JOIN_LOBBY', data: { playerId: 'p1', name: 'Alice' } })
    );

    const readyRes = EventRouter.handleMessage(
      JSON.stringify({ event: 'PLAYER_READY', data: { playerId: 'p1', ready: true } })
    );
    expect(readyRes?.event).toBe('LOBBY_UPDATED');
    expect((readyRes?.data as { players: LobbyPlayer[] }).players[0].ready).toBe(true);

    const toggleRes = EventRouter.handleMessage(
      JSON.stringify({ event: 'PLAYER_READY', data: { playerId: 'p1' } })
    );
    expect((toggleRes?.data as { players: LobbyPlayer[] }).players[0].ready).toBe(false);

    const unknownRes = EventRouter.handleMessage(
      JSON.stringify({ event: 'PLAYER_READY', data: { playerId: 'ghost' } })
    );
    expect(unknownRes?.event).toBe('ERROR');
    expect((unknownRes?.data as { code: string }).code).toBe('PLAYER_NOT_FOUND');
  });

  it('doit refuser START_GAME si moins de 2 joueurs ou si tous ne sont pas prêts', () => {
    EventRouter.handleMessage(
      JSON.stringify({ event: 'JOIN_LOBBY', data: { playerId: 'p1', name: 'Alice', ready: true } })
    );

    const notEnough = EventRouter.handleMessage(JSON.stringify({ event: 'START_GAME', data: {} }));
    expect(notEnough?.event).toBe('ERROR');
    expect((notEnough?.data as { code: string }).code).toBe('NOT_ENOUGH_PLAYERS');

    EventRouter.handleMessage(
      JSON.stringify({ event: 'JOIN_LOBBY', data: { playerId: 'p2', name: 'Bob', ready: false } })
    );

    const notReady = EventRouter.handleMessage(JSON.stringify({ event: 'START_GAME', data: {} }));
    expect(notReady?.event).toBe('ERROR');
    expect((notReady?.data as { code: string }).code).toBe('PLAYERS_NOT_READY');
  });

  it('doit lancer la partie et diffuser la grille 13x13 via GAME_STATE quand tout le monde est prêt', () => {
    EventRouter.handleMessage(
      JSON.stringify({ event: 'JOIN_LOBBY', data: { lobbyId: 'room_42', playerId: 'p1', name: 'Alice', ready: true } })
    );
    EventRouter.handleMessage(
      JSON.stringify({ event: 'JOIN_LOBBY', data: { lobbyId: 'room_42', playerId: 'p2', name: 'Bob', ready: true } })
    );

    const startRes = EventRouter.handleMessage(JSON.stringify({ event: 'START_GAME', data: {} }));
    expect(startRes?.event).toBe('GAME_STATE');

    const data = startRes?.data as {
      lobbyId: string;
      status: string;
      width: number;
      height: number;
      grid: number[][];
      players: LobbyPlayer[];
    };

    expect(data.lobbyId).toBe('room_42');
    expect(data.status).toBe('playing');
    expect(data.width).toBe(13);
    expect(data.height).toBe(13);
    expect(data.grid).toHaveLength(13);
    expect(data.grid[0]).toHaveLength(13);
    expect(data.grid).toEqual(EventRouter.getGrid().getLayout());
    expect(data.players).toHaveLength(2);
    expect(data.players[0]).toMatchObject({ id: 'p1', x: 0, y: 0 });
    expect(data.players[1]).toMatchObject({ id: 'p2', x: 12, y: 0 });
  });

  it('doit renvoyer la grille courante sur GET_GRID', () => {
    const customGrid = new Grid(13, 13);
    EventRouter.setGrid(customGrid);

    const res = EventRouter.handleMessage(JSON.stringify({ event: 'GET_GRID', data: {} }));
    expect(res?.event).toBe('GRID_UPDATED');

    const data = res?.data as { width: number; height: number; grid: number[][] };
    expect(data.width).toBe(13);
    expect(data.height).toBe(13);
    expect(data.grid).toEqual(customGrid.getLayout());
  });

  it('doit traiter correctement l événement PLAYER_MOVE en zone libre', () => {
    const raw = JSON.stringify({
      event: 'PLAYER_MOVE',
      data: { direction: 'RIGHT', playerId: 'p1', x: 0, y: 0 }
    });

    const response = EventRouter.handleMessage(raw);

    expect(response).not.toBeNull();
    expect(response?.event).toBe('POSITION_UPDATED');

    const data = response?.data as {
      direction: string;
      playerId: string;
      x: number;
      y: number;
    };

    expect(data.direction).toBe('RIGHT');
    expect(data.playerId).toBe('p1');
    expect(data.x).toBe(1);
    expect(data.y).toBe(0);
  });

  it('doit utiliser la grille injectée via setGrid() pour valider les collisions', () => {
    const customGrid = new Grid(13, 13);
    const layout = customGrid.getLayout();
    layout[0][0] = 0; // (x=0, y=0)
    layout[0][1] = 0; // (x=1, y=0) : case libre à droite
    layout[1][0] = 1; // (x=0, y=1) : mur en bas
    EventRouter.setGrid(customGrid);

    // Déplacement valide vers (1, 0)
    const moveRight = EventRouter.handleMessage(JSON.stringify({
      event: 'PLAYER_MOVE',
      data: { direction: 'RIGHT', playerId: 'p_grid_test', x: 0, y: 0 }
    }));
    expect((moveRight?.data as { x: number; y: number }).x).toBe(1);
    expect((moveRight?.data as { x: number; y: number }).y).toBe(0);

    // Déplacement bloqué par le mur vers (0, 1) depuis (0, 0)
    const moveDown = EventRouter.handleMessage(JSON.stringify({
      event: 'PLAYER_MOVE',
      data: { direction: 'DOWN', playerId: 'p_grid_blocked', x: 0, y: 0 }
    }));
    expect((moveDown?.data as { x: number; y: number }).x).toBe(0);
    expect((moveDown?.data as { x: number; y: number }).y).toBe(0);
  });

  it('doit renvoyer UNKNOWN_EVENT pour un événement non reconnu', () => {
    const raw = JSON.stringify({
      event: 'NON_EXISTING_EVENT',
      data: {}
    });

    const response = EventRouter.handleMessage(raw);

    expect(response).not.toBeNull();
    expect(response?.event).toBe('ERROR');

    const data = response?.data as { code: string };
    expect(data.code).toBe('UNKNOWN_EVENT');
  });

  it('doit retourner une erreur si le JSON est mal formé', () => {
    const raw = 'Ceci n est pas du JSON';

    const response = EventRouter.handleMessage(raw);

    expect(response).not.toBeNull();
    expect(response?.event).toBe('ERROR');

    const data = response?.data as { code: string };
    expect(data.code).toBe('INVALID_JSON');
  });

  describe('PLACE_BOMB & BOMB_EXPLODED', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.clearAllTimers();
      jest.useRealTimers();
    });

    it('doit traiter correctement l événement PLACE_BOMB et renvoyer BOMB_PLACED', () => {
      const raw = JSON.stringify({
        event: 'PLACE_BOMB',
        data: { playerId: 'p1', x: 4, y: 5 }
      });

      const response = EventRouter.handleMessage(raw);

      expect(response).not.toBeNull();
      expect(response?.event).toBe('BOMB_PLACED');

      const data = response?.data as {
        bombId: string;
        playerId: string;
        x: number;
        y: number;
        radius: number;
      };

      expect(data.bombId).toBe('bomb-1');
      expect(data.playerId).toBe('p1');
      expect(data.x).toBe(4);
      expect(data.y).toBe(5);
      expect(data.radius).toBe(2);
    });

    it('doit diffuser BOMB_EXPLODED après le délai en détruisant les caisses sur la grille', () => {
      const grid = new Grid(5, 5);
      const layout = grid.getLayout();
      layout[2][2] = 0;
      layout[2][3] = 2; // Caisse à droite
      layout[2][1] = 0; // Case vide à gauche
      layout[3][2] = 0; // Case vide en bas
      layout[1][2] = 1; // Mur incassable en haut

      const onBroadcast = jest.fn<void, [ServerMessage]>();
      const raw = JSON.stringify({
        event: 'PLACE_BOMB',
        data: { playerId: 'p1', x: 2, y: 2, radius: 1 }
      });

      const response = EventRouter.handleMessage(raw, {
        grid,
        bonusManager: new BonusManager(0),
        onBroadcast,
        bombDelayMs: 3000
      });

      expect(response).not.toBeNull();
      expect(response?.event).toBe('BOMB_PLACED');

      const placedData = response?.data as {
        bombId: string;
        playerId: string;
        x: number;
        y: number;
        radius: number;
      };

      // Avant expiration du délai, aucune explosion diffusée
      jest.advanceTimersByTime(2999);
      expect(onBroadcast).not.toHaveBeenCalled();

      // À expiration, l'explosion est diffusée et la caisse est détruite
      jest.advanceTimersByTime(1);
      expect(onBroadcast).toHaveBeenCalledTimes(1);

      const broadcastPayload = onBroadcast.mock.calls[0][0];
      expect(broadcastPayload.event).toBe('BOMB_EXPLODED');

      const explodedData = broadcastPayload.data as {
        bombId: string;
        x: number;
        y: number;
        affectedTiles: Array<{ x: number; y: number }>;
        destroyedCrates: Array<{ x: number; y: number }>;
      };
      expect(explodedData.bombId).toBe(placedData.bombId);
      expect(explodedData.x).toBe(2);
      expect(explodedData.y).toBe(2);
      expect(explodedData.affectedTiles).toHaveLength(4);
      expect(explodedData.affectedTiles).toContainEqual({ x: 2, y: 2 });
      expect(explodedData.affectedTiles).toContainEqual({ x: 3, y: 2 });
      expect(explodedData.affectedTiles).toContainEqual({ x: 1, y: 2 });
      expect(explodedData.affectedTiles).toContainEqual({ x: 2, y: 3 });
      expect(explodedData.destroyedCrates).toHaveLength(1);
      expect(explodedData.destroyedCrates).toContainEqual({ x: 3, y: 2 });

      expect(grid.getLayout()[2][3]).toBe(0);
      expect(grid.getLayout()[1][2]).toBe(1);
    });

    it('doit appliquer les valeurs par défaut pour PLACE_BOMB sans options ni coordonnées', () => {
      const raw = JSON.stringify({ event: 'PLACE_BOMB' });

      const response = EventRouter.handleMessage(raw);

      expect(response).not.toBeNull();
      expect(response?.event).toBe('BOMB_PLACED');

      const placedData = response?.data as {
        playerId: string;
        x: number;
        y: number;
        radius: number;
      };
      expect(placedData.playerId).toBe('unknown');
      expect(placedData.x).toBe(0);
      expect(placedData.y).toBe(0);
      expect(placedData.radius).toBe(2);

      expect(() => jest.advanceTimersByTime(3000)).not.toThrow();
    });

    it('doit diffuser BONUS_SPAWNED lors de la destruction d une caisse et BONUS_COLLECTED au ramassage', () => {
      const grid = new Grid(5, 5);
      const layout = grid.getLayout();
      layout[2][2] = 0;
      layout[2][3] = 2; // Caisse à droite
      layout[2][1] = 0;
      layout[1][2] = 1;
      layout[3][2] = 1;
      EventRouter.setGrid(grid);

      const deterministicBonuses = new BonusManager(1, () => 0);
      EventRouter.setBonusManager(deterministicBonuses);
      expect(EventRouter.getBonusManager()).toBe(deterministicBonuses);

      const onBroadcast = jest.fn<void, [ServerMessage]>();
      EventRouter.handleMessage(
        JSON.stringify({
          event: 'PLACE_BOMB',
          data: { playerId: 'p1', x: 2, y: 2, radius: 1 }
        }),
        { onBroadcast, bombDelayMs: 1000 }
      );

      jest.advanceTimersByTime(1000);

      expect(onBroadcast).toHaveBeenCalledTimes(2);
      expect(onBroadcast.mock.calls[0][0].event).toBe('BOMB_EXPLODED');
      expect(onBroadcast.mock.calls[1][0]).toEqual({
        event: 'BONUS_SPAWNED',
        data: {
          bonusId: 'bonus-1',
          type: 'FIRE_UP',
          x: 3,
          y: 2
        }
      });

      // Le joueur p1 se déplace de (2, 2) vers (3, 2) pour ramasser le bonus FIRE_UP
      const moveRes = EventRouter.handleMessage(
        JSON.stringify({
          event: 'PLAYER_MOVE',
          data: { playerId: 'p1', direction: 'RIGHT', x: 2, y: 2 }
        }),
        { onBroadcast }
      );
      expect(moveRes?.event).toBe('POSITION_UPDATED');
      expect(onBroadcast).toHaveBeenCalledTimes(3);
      expect(onBroadcast.mock.calls[2][0]).toEqual({
        event: 'BONUS_COLLECTED',
        data: {
          bonusId: 'bonus-1',
          playerId: 'p1',
          type: 'FIRE_UP',
          x: 3,
          y: 2
        }
      });
      expect(deterministicBonuses.getAt(3, 2)).toBeNull();

      // La prochaine bombe de p1 sans radius explicite doit profiter de FIRE_UP (radius 3)
      const nextBomb = EventRouter.handleMessage(
        JSON.stringify({
          event: 'PLACE_BOMB',
          data: { playerId: 'p1', x: 3, y: 2 }
        }),
        { onBroadcast }
      );
      expect((nextBomb?.data as { radius: number }).radius).toBe(3);
    });
  });

  it('doit renvoyer INVALID_MESSAGE pour un JSON sans événement', () => {
    const response = EventRouter.handleMessage('null');

    expect(response?.event).toBe('ERROR');
    expect((response?.data as { code: string }).code).toBe('INVALID_MESSAGE');
  });

  describe('Dégâts des explosions & GAME_OVER', () => {
    const createEmptyGrid = (size = 13): Grid => {
      const grid = new Grid(size, size);
      grid.getLayout().forEach((row) => row.fill(0));
      return grid;
    };

    const send = (
      event: string,
      data: Record<string, unknown>,
      onBroadcast?: (message: ServerMessage) => void
    ): ServerMessage | null =>
      EventRouter.handleMessage(JSON.stringify({ event, data }), { onBroadcast });

    beforeEach(() => {
      jest.useFakeTimers();
      EventRouter.setGrid(createEmptyGrid());
    });

    afterEach(() => {
      jest.clearAllTimers();
      jest.useRealTimers();
    });

    it('doit utiliser la position serveur du joueur pour poser la bombe', () => {
      send('JOIN_LOBBY', { playerId: 'pos-p1' });

      const response = send('PLACE_BOMB', { playerId: 'pos-p1', x: 7, y: 7 });

      expect(response?.event).toBe('BOMB_PLACED');
      expect(response?.data).toMatchObject({ playerId: 'pos-p1', x: 0, y: 0 });
    });

    it('annonce le dernier survivant après une explosion', () => {
      const onBroadcast = jest.fn<void, [ServerMessage]>();

      send('JOIN_LOBBY', { playerId: 'winner-test-p1' }); // spawn (0, 0)
      send('JOIN_LOBBY', { playerId: 'winner-test-p2' }); // spawn (12, 0)
      for (let i = 0; i < 3; i += 1) {
        send('PLAYER_MOVE', { playerId: 'winner-test-p2', direction: 'LEFT' });
      }

      send('PLACE_BOMB', { playerId: 'winner-test-p1' }, onBroadcast);
      jest.advanceTimersByTime(3000);

      expect(onBroadcast).toHaveBeenCalledTimes(2);
      expect(onBroadcast).toHaveBeenNthCalledWith(1, {
        event: 'BOMB_EXPLODED',
        data: expect.objectContaining({ playerId: 'winner-test-p1', x: 0, y: 0 })
      });
      expect(onBroadcast).toHaveBeenNthCalledWith(2, {
        event: 'GAME_OVER',
        data: { winnerId: 'winner-test-p2', reason: 'last_player_standing' }
      });

      const bombAfterEnd = send('PLACE_BOMB', { playerId: 'winner-test-p2' });
      expect(bombAfterEnd?.event).toBe('ERROR');
      expect((bombAfterEnd?.data as { code: string }).code).toBe('GAME_OVER');

      const moveAfterEnd = send('PLAYER_MOVE', { playerId: 'winner-test-p2', direction: 'UP' });
      expect(moveAfterEnd?.event).toBe('ERROR');
      expect((moveAfterEnd?.data as { code: string }).code).toBe('GAME_OVER');
    });

    it('empêche un joueur éliminé de bouger ou de poser une bombe tant que la partie continue', () => {
      const onBroadcast = jest.fn<void, [ServerMessage]>();

      send('JOIN_LOBBY', { playerId: 'elim-p1' }); // (0, 0)
      send('JOIN_LOBBY', { playerId: 'elim-p2' }); // (12, 0)
      send('JOIN_LOBBY', { playerId: 'elim-p3' }); // (0, 12)

      send('PLACE_BOMB', { playerId: 'elim-p1' }, onBroadcast);
      jest.advanceTimersByTime(3000);

      // Un seul joueur éliminé sur trois : pas de fin de partie
      expect(onBroadcast).toHaveBeenCalledTimes(1);
      expect(onBroadcast.mock.calls[0][0].event).toBe('BOMB_EXPLODED');

      const bomb = send('PLACE_BOMB', { playerId: 'elim-p1' });
      expect(bomb?.event).toBe('ERROR');
      expect((bomb?.data as { code: string }).code).toBe('PLAYER_ELIMINATED');

      const move = send('PLAYER_MOVE', { playerId: 'elim-p1', direction: 'RIGHT' });
      expect(move?.event).toBe('POSITION_UPDATED');
      expect(move?.data).toMatchObject({ x: 0, y: 0 });
    });

    it('déclare un nul et ignore les bombes de l ancienne partie après redémarrage', () => {
      const onBroadcast = jest.fn<void, [ServerMessage]>();

      send('JOIN_LOBBY', { playerId: 'draw-test-p1' }); // (0, 0)
      send('JOIN_LOBBY', { playerId: 'draw-test-p2' }); // (12, 0)
      // p2 se place à côté de p1, dans le rayon de sa bombe
      for (let i = 0; i < 11; i += 1) {
        send('PLAYER_MOVE', { playerId: 'draw-test-p2', direction: 'LEFT' });
      }

      send('PLACE_BOMB', { playerId: 'draw-test-p1' }, onBroadcast);
      jest.advanceTimersByTime(1000);
      send('PLACE_BOMB', { playerId: 'draw-test-p2' }, onBroadcast);
      jest.advanceTimersByTime(2000);

      expect(onBroadcast).toHaveBeenCalledTimes(2);
      expect(onBroadcast).toHaveBeenNthCalledWith(2, {
        event: 'GAME_OVER',
        data: { winnerId: null, reason: 'draw' }
      });

      // Un JOIN_LOBBY après GAME_OVER démarre une nouvelle partie
      const rematchResponse = send('JOIN_LOBBY', { playerId: 'rematch-test-p1' });
      expect(rematchResponse?.event).toBe('LOBBY_UPDATED');
      expect((rematchResponse?.data as { players: LobbyPlayer[] }).players).toHaveLength(1);

      const bombResponse = send('PLACE_BOMB', { playerId: 'rematch-test-p1' }, onBroadcast);
      expect(bombResponse?.event).toBe('BOMB_PLACED');

      // La bombe de p2 (ancienne partie) expire ici mais doit être ignorée
      jest.advanceTimersByTime(1000);
      expect(onBroadcast).toHaveBeenCalledTimes(2);

      jest.advanceTimersByTime(2000);
      expect(onBroadcast).toHaveBeenCalledTimes(4);
      expect(onBroadcast).toHaveBeenNthCalledWith(4, {
        event: 'GAME_OVER',
        data: { winnerId: null, reason: 'draw' }
      });
    });
  });
});
