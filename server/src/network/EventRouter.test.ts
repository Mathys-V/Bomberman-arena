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

    it('n applique BOMB_UP qu après activation de sa touche', () => {
      EventRouter.handleMessage(JSON.stringify({
        event: 'JOIN_LOBBY',
        data: { playerId: 'p1', name: 'Joueur 1' }
      }));

      const bonusManager = new BonusManager(0);
      bonusManager.spawnBonus(1, 0, 'BOMB_UP');
      EventRouter.setBonusManager(bonusManager);

      const grid = EventRouter.getGrid();
      grid.getLayout()[0][1] = 0;

      const onBroadcast = jest.fn<void, [ServerMessage]>();
      EventRouter.handleMessage(JSON.stringify({
        event: 'PLAYER_MOVE',
        data: { playerId: 'p1', direction: 'RIGHT', x: 0, y: 0 }
      }), { grid, bonusManager, onBroadcast });

      const first = EventRouter.handleMessage(JSON.stringify({
        event: 'PLACE_BOMB',
        data: { playerId: 'p1' }
      }), { grid, bonusManager });
      const beforeActivation = EventRouter.handleMessage(JSON.stringify({
        event: 'PLACE_BOMB',
        data: { playerId: 'p1', x: 1, y: 0 }
      }), { grid, bonusManager });
      const activation = EventRouter.handleMessage(JSON.stringify({
        event: 'USE_BONUS',
        data: { playerId: 'p1', slot: 1 }
      }), { grid, bonusManager });
      const second = EventRouter.handleMessage(JSON.stringify({
        event: 'PLACE_BOMB',
        data: { playerId: 'p1', x: 1, y: 0 }
      }), { grid, bonusManager });
      const third = EventRouter.handleMessage(JSON.stringify({
        event: 'PLACE_BOMB',
        data: { playerId: 'p1', x: 1, y: 0 }
      }), { grid, bonusManager });

      expect(onBroadcast).toHaveBeenCalledWith({
        event: 'BONUS_COLLECTED',
        data: {
          bonusId: 'bonus-1',
          playerId: 'p1',
          type: 'BOMB_UP',
          slot: 1,
          x: 1,
          y: 0
        }
      });
      expect(first?.event).toBe('BOMB_PLACED');
      expect(first?.data).toEqual(
        expect.objectContaining({ x: 1, y: 0, radius: 2 })
      );
      expect(beforeActivation?.event).toBe('ERROR');
      expect(activation?.event).toBe('BONUS_ACTIVATED');
      expect(second?.event).toBe('BOMB_PLACED');
      expect(third?.event).toBe('ERROR');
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
          slot: 1,
          x: 3,
          y: 2
        }
      });
      expect(deterministicBonuses.getAt(3, 2)).toBeNull();

      const activation = EventRouter.handleMessage(
        JSON.stringify({
          event: 'USE_BONUS',
          data: { playerId: 'p1', slot: 1 }
        }),
        { onBroadcast }
      );
      expect(activation?.event).toBe('BONUS_ACTIVATED');

      // La prochaine bombe de p1 sans radius explicite profite du bonus activé.
      // La prochaine bombe de p1 sans radius ni coordonnées explicites utilise sa position (3, 2) et FIRE_UP (radius 3)
      const nextBomb = EventRouter.handleMessage(
        JSON.stringify({
          event: 'PLACE_BOMB',
          data: { playerId: 'p1' }
        }),
        { onBroadcast }
      );
      expect(nextBomb?.data).toMatchObject({
        playerId: 'p1',
        x: 3,
        y: 2,
        radius: 3
      });
    });
  });

  describe('Dégâts aux joueurs & Fin de partie (GAME_OVER)', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.clearAllTimers();
      jest.useRealTimers();
    });

    it('doit éliminer les joueurs touchés, bloquer leurs actions et diffuser GAME_OVER au dernier survivant', () => {
      EventRouter.handleMessage(
        JSON.stringify({ event: 'JOIN_LOBBY', data: { playerId: 'p1', name: 'Alice', ready: true } })
      );
      EventRouter.handleMessage(
        JSON.stringify({ event: 'JOIN_LOBBY', data: { playerId: 'p2', name: 'Bob', ready: true } })
      );
      EventRouter.handleMessage(
        JSON.stringify({ event: 'JOIN_LOBBY', data: { playerId: 'p3', name: 'Charlie', ready: true } })
      );
      EventRouter.handleMessage(JSON.stringify({ event: 'START_GAME', data: {} }));
      expect(EventRouter.getGameStatus()).toBe('playing');

      const onBroadcast = jest.fn<void, [ServerMessage]>();
      const noBonus = new BonusManager(0);

      // Bombe sur le spawn de p2 (12, 0) : p2 est éliminé mais p1 et p3 restent en vie
      EventRouter.handleMessage(
        JSON.stringify({ event: 'PLACE_BOMB', data: { playerId: 'p1', x: 12, y: 0, radius: 1 } }),
        { onBroadcast, bonusManager: noBonus, bombDelayMs: 1000 }
      );
      jest.advanceTimersByTime(1000);

      expect(onBroadcast).toHaveBeenCalledTimes(2);
      expect(onBroadcast.mock.calls[0][0].event).toBe('BOMB_EXPLODED');
      expect(onBroadcast.mock.calls[1][0]).toEqual({
        event: 'PLAYER_ELIMINATED',
        data: { playerId: 'p2', x: 12, y: 0, byPlayerId: 'p1' }
      });
      expect(EventRouter.getGameStatus()).toBe('playing');

      // Le joueur éliminé p2 ne peut plus bouger ni poser de bombe
      const moveEliminated = EventRouter.handleMessage(
        JSON.stringify({ event: 'PLAYER_MOVE', data: { playerId: 'p2', direction: 'LEFT' } })
      );
      expect(moveEliminated?.event).toBe('ERROR');
      expect((moveEliminated?.data as { code: string }).code).toBe('PLAYER_ELIMINATED');

      const bombEliminated = EventRouter.handleMessage(
        JSON.stringify({ event: 'PLACE_BOMB', data: { playerId: 'p2', x: 12, y: 0 } })
      );
      expect(bombEliminated?.event).toBe('ERROR');
      expect((bombEliminated?.data as { code: string }).code).toBe('PLAYER_ELIMINATED');

      // Bombe sur le spawn de p3 (0, 12) : il ne reste que p1 -> GAME_OVER
      EventRouter.handleMessage(
        JSON.stringify({ event: 'PLACE_BOMB', data: { playerId: 'p1', x: 0, y: 12, radius: 1 } }),
        { onBroadcast, bonusManager: noBonus, bombDelayMs: 1000 }
      );
      jest.advanceTimersByTime(1000);

      expect(onBroadcast).toHaveBeenCalledTimes(5);
      expect(onBroadcast.mock.calls[3][0]).toEqual({
        event: 'PLAYER_ELIMINATED',
        data: { playerId: 'p3', x: 0, y: 12, byPlayerId: 'p1' }
      });
      expect(onBroadcast.mock.calls[4][0]).toEqual({
        event: 'GAME_OVER',
        data: { winnerId: 'p1', reason: 'LAST_SURVIVOR' }
      });
      expect(EventRouter.getGameStatus()).toBe('finished');

      // Une fois la partie terminée, les actions sont rejetées avec GAME_FINISHED
      const moveAfterGameOver = EventRouter.handleMessage(
        JSON.stringify({ event: 'PLAYER_MOVE', data: { playerId: 'p1', direction: 'RIGHT' } })
      );
      expect(moveAfterGameOver?.event).toBe('ERROR');
      expect((moveAfterGameOver?.data as { code: string }).code).toBe('GAME_FINISHED');
    });

    it('doit diffuser GAME_OVER avec winnerId null (DRAW) si tous les survivants meurent ensemble et ne pas dupliquer GAME_OVER', () => {
      const grid = new Grid(5, 5);
      const layout = grid.getLayout();
      layout[0][0] = 0;
      layout[0][1] = 0;
      layout[0][2] = 0;
      EventRouter.setGrid(grid);

      // Place p1 en (0, 0) et p2 en (1, 0)
      EventRouter.handleMessage(
        JSON.stringify({ event: 'PLAYER_MOVE', data: { playerId: 'p1', direction: 'LEFT', x: 0, y: 0 } })
      );
      EventRouter.handleMessage(
        JSON.stringify({ event: 'PLAYER_MOVE', data: { playerId: 'p2', direction: 'RIGHT', x: 0, y: 0 } })
      );

      const onBroadcast = jest.fn<void, [ServerMessage]>();
      const noBonus = new BonusManager(0);

      // Deux bombes posées : la 1re élimine p1 et p2 en même temps, la 2e explose après GAME_OVER
      EventRouter.handleMessage(
        JSON.stringify({ event: 'PLACE_BOMB', data: { playerId: 'p1', x: 0, y: 0, radius: 1 } }),
        { onBroadcast, bonusManager: noBonus, bombDelayMs: 1000 }
      );
      EventRouter.handleMessage(
        JSON.stringify({ event: 'PLACE_BOMB', data: { playerId: 'p2', x: 2, y: 0, radius: 1 } }),
        { onBroadcast, bonusManager: noBonus, bombDelayMs: 2000 }
      );

      jest.advanceTimersByTime(1000);

      const gameOverMessages = onBroadcast.mock.calls
        .map((call) => call[0])
        .filter((msg) => msg.event === 'GAME_OVER');
      expect(gameOverMessages).toHaveLength(1);
      expect(gameOverMessages[0]).toEqual({
        event: 'GAME_OVER',
        data: { winnerId: null, reason: 'DRAW' }
      });

      // La 2e bombe explose mais ne déclenche pas de second GAME_OVER
      jest.advanceTimersByTime(1000);
      const totalGameOverAfter = onBroadcast.mock.calls
        .map((call) => call[0])
        .filter((msg) => msg.event === 'GAME_OVER');
      expect(totalGameOverAfter).toHaveLength(1);
    });

    it('ne doit pas dupliquer GAME_OVER si un autre joueur est éliminé après la fin de partie', () => {
      EventRouter.handleMessage(
        JSON.stringify({ event: 'JOIN_LOBBY', data: { playerId: 'p1', name: 'Alice', ready: true } })
      );
      EventRouter.handleMessage(
        JSON.stringify({ event: 'JOIN_LOBBY', data: { playerId: 'p2', name: 'Bob', ready: true } })
      );
      EventRouter.handleMessage(JSON.stringify({ event: 'START_GAME', data: {} }));

      const onBroadcast = jest.fn<void, [ServerMessage]>();
      const noBonus = new BonusManager(0);

      // Bombe 1 élimine p2 à t=1000ms -> GAME_OVER (winner: p1)
      EventRouter.handleMessage(
        JSON.stringify({ event: 'PLACE_BOMB', data: { playerId: 'p1', x: 12, y: 0, radius: 1 } }),
        { onBroadcast, bonusManager: noBonus, bombDelayMs: 1000 }
      );
      // Bombe 2 élimine p1 à t=2000ms (après GAME_OVER) -> ne doit pas ré-émettre GAME_OVER
      EventRouter.handleMessage(
        JSON.stringify({ event: 'PLACE_BOMB', data: { playerId: 'p2', x: 0, y: 0, radius: 1 } }),
        { onBroadcast, bonusManager: noBonus, bombDelayMs: 2000 }
      );

      jest.advanceTimersByTime(2000);

      const gameOverEvents = onBroadcast.mock.calls
        .map((call) => call[0])
        .filter((msg) => msg.event === 'GAME_OVER');
      expect(gameOverEvents).toHaveLength(1);
      expect(gameOverEvents[0].data).toEqual({ winnerId: 'p1', reason: 'LAST_SURVIVOR' });
    });
  });
});
