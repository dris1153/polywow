import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { isAuthenticated } from './dashboard-auth';
import { isSameOrigin } from './request-origin';

export interface UiSocketHub {
  broadcast(topic: string, data: unknown): void;
  close(): void;
}

const HEARTBEAT_MS = 30_000;

export function attachSocketHub(server: Server, sessionSecret: string): UiSocketHub {
  // Clients only receive; any inbound frame beyond a ping is noise, so cap it tiny.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const alive = new WeakSet<WebSocket>();

  function reject(socket: import('node:stream').Duplex, status: string): void {
    socket.on('error', () => {});
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  }

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {}); // Node drops its own listener on upgrade; an unhandled reset would crash the process.
    try {
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');
      if (pathname !== '/ws' || !isAuthenticated(req, sessionSecret)) return reject(socket, '401 Unauthorized');
      if (!isSameOrigin(req)) return reject(socket, '403 Forbidden');
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    } catch {
      reject(socket, '400 Bad Request');
    }
  });

  wss.on('connection', (ws) => {
    alive.add(ws);
    ws.on('error', () => ws.terminate());
    ws.on('pong', () => alive.add(ws));
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (!alive.has(client)) {
        client.terminate();
        continue;
      }
      alive.delete(client);
      client.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return {
    broadcast(topic, data) {
      const message = JSON.stringify({ topic, data, ts: Date.now() });
      for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN) client.send(message);
      }
    },
    close() {
      clearInterval(heartbeat);
      for (const client of wss.clients) client.terminate();
      wss.close();
    },
  };
}
