// server/server.ts
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { EventRouter, ServerMessage } from './src/network/EventRouter';
import { Grid } from './src/engine/Grid';

const GRID_WIDTH = 15;
const GRID_HEIGHT = 13;

export const gameGrid = new Grid(GRID_WIDTH, GRID_HEIGHT);

// Serveur HTTP de base pour Jest
export const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Bomberman Arena Server\n');
});

export const wss = new WebSocketServer({ server });

/**
 * Diffuse un message serveur sérialisé en JSON à tous les clients WebSocket connectés.
 *
 * @param message Message serveur à diffuser.
 */
export function broadcast(message: ServerMessage): void {
  const serialized = JSON.stringify(message);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  });
}

wss.on('connection', (ws) => {
  console.log('[WebSocket] Nouveau client connecté');

  ws.on('message', (rawMessage) => {
    const messageString = rawMessage.toString();
    console.log(`[WebSocket] Message reçu : ${messageString}`);

    // Routage du message via EventRouter
    const response = EventRouter.handleMessage(messageString, {
      grid: gameGrid,
      onBroadcast: broadcast
    });

    // Diffusion de la réponse (ou unicast en cas d'erreur)
    if (response) {
      if (response.event === 'ERROR') {
        ws.send(JSON.stringify(response));
      } else {
        broadcast(response);
      }
    }
  });

  ws.on('close', () => {
    console.log('[WebSocket] Client déconnecté');
  });
});

const PORT = process.env.PORT || 8080;
if (process.env.NODE_ENV !== 'test') {
  server.listen(PORT, () => {
    console.log(`[WebSocket] Serveur démarré sur le port ${PORT}`);
  });
}