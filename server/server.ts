// server/server.ts
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { EventRouter, ServerMessage } from './src/network/EventRouter';

// Serveur HTTP de base pour Jest
export const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Bomberman Arena Server\n');
});

export const wss = new WebSocketServer({ server });

/**
 * Diffuse un message serveur sérialisé en JSON à tous les clients WebSocket ouverts.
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
      onBroadcast: broadcast
    });

    // Diffusion à tous les clients (ou uniquement à l'émetteur en cas d'erreur)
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
