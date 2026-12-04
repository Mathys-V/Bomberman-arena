// server/src/network/EventRouter.test.ts
import { EventRouter } from './EventRouter';
import { Grid } from '../engine/Grid';

describe('EventRouter (WebSocket Logic)', () => {
  beforeEach(() => {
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
      players: Array<{ name: string }>;
    };

    expect(data.lobbyId).toBe('room_123');
    expect(data.players[0].name).toBe('Player');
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
      players: Array<{ id: string; name: string }>;
    };

    expect(data.lobbyId).toBe('default_room');
    expect(data.players[0].id).toBe('unknown');
    expect(data.players[0].name).toBe('Player');
  });

  it('doit traiter correctement l événement PLAYER_MOVE', () => {
    const raw = JSON.stringify({
      event: 'PLAYER_MOVE',
      data: { direction: 'RIGHT', playerId: 'p1', x: 2, y: 3 }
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
    expect(data.x).toBe(2);
    expect(data.y).toBe(3);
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
      playerId: string;
      x: number;
      y: number;
    };

    expect(data.playerId).toBe('p1');
    expect(data.x).toBe(4);
    expect(data.y).toBe(5);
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
});
