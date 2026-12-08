// server/src/network/EventRouter.test.ts
import { EventRouter, ServerMessage } from './EventRouter';
import { Grid } from '../engine/Grid';

describe('EventRouter (WebSocket Logic)', () => {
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

    it('doit renvoyer BOMB_PLACED puis diffuser BOMB_EXPLODED après le délai en détruisant les caisses', () => {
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
      expect(placedData.bombId).toMatch(/^bomb-\d+$/);
      expect(placedData.playerId).toBe('p1');
      expect(placedData.x).toBe(2);
      expect(placedData.y).toBe(2);
      expect(placedData.radius).toBe(1);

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

      // Vérifie que l'expiration sans callback onBroadcast ne lève pas d'erreur
      expect(() => jest.advanceTimersByTime(3000)).not.toThrow();
    });
  });
});
