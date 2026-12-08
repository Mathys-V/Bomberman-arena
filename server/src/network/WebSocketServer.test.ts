import { WebSocketServer } from './WebSocketServer';
import { Grid } from '../engine/Grid';
import { EventRouter } from './EventRouter';
import { BonusManager } from '../entities/Bonus';
import WebSocket from 'ws';

describe('WebSocketServer Wrapper', () => {
  const PORT = 8092;
  let wsServer: WebSocketServer;

  beforeEach(() => {
    EventRouter.reset();
    wsServer = new WebSocketServer();
  });

  afterEach(() => {
    wsServer.stop();
  });

  it('devrait démarrer le serveur, router un message et s arrêter proprement', (done) => {
    wsServer.start(PORT);

    const client = new WebSocket(`ws://localhost:${PORT}`);

    client.on('open', () => {
      client.send(JSON.stringify({
        event: 'PLAYER_MOVE',
        data: { direction: 'UP', playerId: 'test_p1' }
      }));
    });

    client.on('message', (messageData) => {
      const response = JSON.parse(messageData.toString());
      expect(response.event).toBe('POSITION_UPDATED');
      expect(response.data.direction).toBe('UP');

      client.close();
    });

    client.on('close', () => {
      // Attendre un court délai pour que le serveur traite la fermeture côté socket
      setTimeout(() => {
        done();
      }, 50);
    });
  });

  it('devrait diffuser BOMB_PLACED puis BOMB_EXPLODED à tous les clients connectés', (done) => {
    const grid = new Grid(5, 5);
    const layout = grid.getLayout();
    layout[2][2] = 0;
    layout[2][3] = 2;
    layout[2][1] = 0;
    layout[1][2] = 1;
    layout[3][2] = 1;

    const bombPort = 8093;
    EventRouter.setBonusManager(new BonusManager(1, () => 0));
    wsServer = new WebSocketServer(grid, 50);
    wsServer.start(bombPort);

    const clientA = new WebSocket(`ws://localhost:${bombPort}`);
    const clientB = new WebSocket(`ws://localhost:${bombPort}`);
    const eventsA: string[] = [];
    const eventsB: string[] = [];
    let openCount = 0;

    let finished = false;
    const finishIfReady = () => {
      if (
        !finished &&
        eventsA.includes('BONUS_SPAWNED') &&
        eventsB.includes('BONUS_SPAWNED')
      ) {
        finished = true;
        expect(eventsA).toEqual(['BOMB_PLACED', 'BOMB_EXPLODED', 'BONUS_SPAWNED']);
        expect(eventsB).toEqual(['BOMB_PLACED', 'BOMB_EXPLODED', 'BONUS_SPAWNED']);
        expect(grid.getLayout()[2][3]).toBe(0);

        let closedCount = 0;
        const onClosed = () => {
          closedCount += 1;
          if (closedCount === 2) {
            setTimeout(done, 50);
          }
        };
        clientA.once('close', onClosed);
        clientB.once('close', onClosed);
        clientA.close();
        clientB.close();
      }
    };

    const onOpen = () => {
      openCount += 1;
      if (openCount === 2) {
        clientA.send(JSON.stringify({
          event: 'PLACE_BOMB',
          data: { playerId: 'p1', x: 2, y: 2, radius: 1 }
        }));
      }
    };

    clientA.on('open', onOpen);
    clientB.on('open', onOpen);

    clientA.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { event: string };
      eventsA.push(msg.event);
      finishIfReady();
    });

    clientB.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as {
        event: string;
        data: { destroyedCrates?: Array<{ x: number; y: number }> };
      };
      eventsB.push(msg.event);
      if (msg.event === 'BOMB_EXPLODED') {
        expect(msg.data.destroyedCrates).toContainEqual({ x: 3, y: 2 });
      }
      finishIfReady();
    });
  });

  it('devrait diffuser GAME_OVER à tous les clients quand il ne reste qu un survivant', (done) => {
    EventRouter.reset();
    const grid = new Grid(5, 5);
    grid.getLayout().forEach((row) => row.fill(0));

    const gameOverPort = 8095;
    wsServer = new WebSocketServer(grid, 50);
    wsServer.start(gameOverPort);

    const clientA = new WebSocket(`ws://localhost:${gameOverPort}`);
    const clientB = new WebSocket(`ws://localhost:${gameOverPort}`);
    const gameOvers: Array<{ winnerId: string | null; reason: string }> = [];
    let openCount = 0;

    const onMessage = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(raw.toString()) as {
        event: string;
        data: { winnerId: string | null; reason: string };
      };
      if (msg.event !== 'GAME_OVER') {
        return;
      }
      gameOvers.push(msg.data);
      if (gameOvers.length === 2) {
        expect(gameOvers).toEqual([
          { winnerId: 'go-p2', reason: 'last_player_standing' },
          { winnerId: 'go-p2', reason: 'last_player_standing' }
        ]);
        let closedCount = 0;
        const onClosed = () => {
          closedCount += 1;
          if (closedCount === 2) {
            EventRouter.reset();
            setTimeout(done, 50);
          }
        };
        clientA.once('close', onClosed);
        clientB.once('close', onClosed);
        clientA.close();
        clientB.close();
      }
    };

    const onOpen = () => {
      openCount += 1;
      if (openCount === 2) {
        clientA.send(JSON.stringify({ event: 'JOIN_LOBBY', data: { playerId: 'go-p1' } }));
        clientB.send(JSON.stringify({ event: 'JOIN_LOBBY', data: { playerId: 'go-p2' } }));
        // go-p1 est en (0, 0) : sa propre bombe l'élimine, go-p2 (12, 0) survit
        clientA.send(JSON.stringify({ event: 'PLACE_BOMB', data: { playerId: 'go-p1', radius: 1 } }));
      }
    };

    clientA.on('open', onOpen);
    clientB.on('open', onOpen);
    clientA.on('message', onMessage);
    clientB.on('message', onMessage);
  });

  it('devrait envoyer ERROR uniquement au client émetteur en cas de JSON invalide', (done) => {
    const errPort = 8094;
    wsServer.start(errPort);

    const client = new WebSocket(`ws://localhost:${errPort}`);

    client.on('open', () => {
      client.send('JSON invalide');
    });

    client.on('message', (raw) => {
      const response = JSON.parse(raw.toString()) as {
        event: string;
        data: { code: string };
      };
      expect(response.event).toBe('ERROR');
      expect(response.data.code).toBe('INVALID_JSON');
      client.once('close', () => {
        setTimeout(done, 50);
      });
      client.close();
    });
  });

  it('ne devrait rien faire si stop() ou broadcast() est appelé sans démarrage préalable', () => {
    expect(() => wsServer.broadcast({ event: 'TEST', data: {} })).not.toThrow();
    expect(() => wsServer.stop()).not.toThrow();
  });
});
