import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { OkxWsConnection } from './okx-ws-connection';

// Real local WS server speaking the OKX frame format.
const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach((fn) => fn()));

async function startServer(onConnection: (ws: WebSocket, received: string[]) => void) {
  const wss = new WebSocketServer({ port: 0 });
  const received: string[] = [];
  wss.on('connection', (ws) => {
    ws.on('message', (m) => received.push(m.toString()));
    onConnection(ws, received);
  });
  await new Promise<void>((resolve) => wss.on('listening', resolve));
  cleanup.push(() => {
    wss.clients.forEach((c) => c.terminate());
    wss.close();
  });
  return { url: `ws://127.0.0.1:${(wss.address() as AddressInfo).port}`, received, wss };
}

const until = async (cond: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timeout waiting for condition');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('OkxWsConnection', () => {
  it('logs in first (seconds timestamp), then subscribes, then emits pushes', async () => {
    const server = await startServer((ws) => {
      ws.on('message', (m) => {
        const msg = JSON.parse(m.toString());
        if (msg.op === 'login') ws.send(JSON.stringify({ event: 'login', code: '0' }));
        if (msg.op === 'subscribe') ws.send(JSON.stringify({ arg: msg.args[0], data: [{ ok: 1 }] }));
      });
    });
    const conn = new OkxWsConnection({
      name: 'private',
      url: server.url,
      login: () => ({ apiKey: 'k', passphrase: 'p', timestamp: '1704876947', sign: 'sig' }),
    });
    cleanup.push(() => conn.close());
    const pushes: unknown[] = [];
    conn.on('message', (p) => pushes.push(p));

    conn.subscribe([{ channel: 'account' }]);
    await until(() => pushes.length === 1);

    const ops = server.received.map((r) => JSON.parse(r));
    expect(ops[0].op).toBe('login');
    expect(ops[0].args[0].timestamp).toMatch(/^\d{10}$/);
    expect(ops[1]).toEqual({ op: 'subscribe', args: [{ channel: 'account' }] });
    expect(conn.status).toBe('open');
  });

  it('reconnects after the server drops it and re-subscribes everything', async () => {
    let connections = 0;
    const server = await startServer((ws) => {
      connections++;
      if (connections === 1) setTimeout(() => ws.terminate(), 50);
    });
    const conn = new OkxWsConnection({ name: 'public', url: server.url });
    cleanup.push(() => conn.close());

    conn.subscribe([{ channel: 'tickers', instId: 'BTC-USDT-SWAP' }]);
    await until(() => connections === 2, 5000);
    await until(() => server.received.filter((r) => r.includes('subscribe')).length === 2);
    expect(JSON.parse(server.received.at(-1)!).args).toEqual([{ channel: 'tickers', instId: 'BTC-USDT-SWAP' }]);
  });

  it('sends ping after idle silence and reconnects when no pong arrives', async () => {
    let connections = 0;
    const server = await startServer(() => {
      connections++;
    });
    const conn = new OkxWsConnection({ name: 'public', url: server.url, idleMs: 100, pongTimeoutMs: 100 });
    cleanup.push(() => conn.close());

    conn.subscribe([{ channel: 'tickers', instId: 'X' }]);
    await until(() => server.received.includes('ping'));
    await until(() => connections >= 2, 5000);
  });

  it('re-logins with fresh args after a rejected login, then gives up after repeated failures', async () => {
    let logins = 0;
    const server = await startServer((ws) => {
      ws.on('message', () => {
        logins++;
        ws.send(JSON.stringify({ event: 'error', code: '60009', msg: 'Login failed.' }));
        ws.send(JSON.stringify({ event: 'login', code: '60009', msg: 'Login failed.' }));
      });
    });
    let loginBuilds = 0;
    const conn = new OkxWsConnection({
      name: 'private',
      url: server.url,
      login: () => ({ apiKey: 'k', passphrase: 'p', timestamp: String(++loginBuilds), sign: 's' }),
    });
    cleanup.push(() => conn.close());
    const errors: string[] = [];
    conn.on('okx-error', (e) => errors.push(e.code));

    conn.subscribe([{ channel: 'account' }]);
    await until(() => errors.includes('login-abandoned'), 15000);
    expect(logins).toBe(3);
    expect(loginBuilds).toBe(3);
    expect(() => conn.subscribe([{ channel: 'orders' }])).toThrow(/closed/);
  }, 20000);

  it('aborts a login that never gets a reply and reconnects', async () => {
    let connections = 0;
    const server = await startServer(() => {
      connections++;
    });
    const conn = new OkxWsConnection({
      name: 'private',
      url: server.url,
      loginTimeoutMs: 100,
      login: () => ({ apiKey: 'k', passphrase: 'p', timestamp: '1', sign: 's' }),
    });
    cleanup.push(() => conn.close());
    conn.subscribe([{ channel: 'account' }]);
    await until(() => connections >= 2, 5000);
  });

  it('emits reconnected after a gap and subscribes only keys it has not sent yet', async () => {
    let connections = 0;
    const server = await startServer((ws) => {
      connections++;
      if (connections === 1) setTimeout(() => ws.terminate(), 80);
    });
    const conn = new OkxWsConnection({ name: 'public', url: server.url });
    cleanup.push(() => conn.close());
    let reconnected = 0;
    conn.on('reconnected', () => reconnected++);

    conn.subscribe([{ channel: 'tickers', instId: 'A' }]);
    await until(() => connections === 2 && conn.status === 'open', 5000);
    await until(() => reconnected === 1);

    const before = server.received.length;
    conn.subscribe([{ channel: 'tickers', instId: 'A' }, { channel: 'tickers', instId: 'B' }]);
    await until(() => server.received.length > before);
    expect(JSON.parse(server.received.at(-1)!).args).toEqual([{ channel: 'tickers', instId: 'B' }]);
  });

  it('does not open a second socket while a reconnect is pending', async () => {
    let connections = 0;
    const server = await startServer((ws) => {
      connections++;
      ws.terminate();
    });
    const conn = new OkxWsConnection({ name: 'public', url: server.url });
    cleanup.push(() => conn.close());

    conn.subscribe([{ channel: 'a' }]);
    await until(() => connections === 1);
    await new Promise((r) => setTimeout(r, 100));
    conn.subscribe([{ channel: 'b' }]);
    await new Promise((r) => setTimeout(r, 200));
    expect(connections).toBe(1);
  });
});
