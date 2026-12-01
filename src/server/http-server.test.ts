import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createHttpServer } from './http-server';
import { attachSocketHub, type UiSocketHub } from './ui-socket-hub';

const config = { dashboardPassword: 'password12345', sessionSecret: 's'.repeat(32) };
const server = createHttpServer({ config, webRoot: 'does-not-exist' });
let base = '';
let hub: UiSocketHub;

beforeAll(async () => {
  hub = attachSocketHub(server, config.sessionSecret);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  hub.close();
  server.close();
});

function loginRequest(password: string): Promise<Response> {
  return fetch(`http://${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password }),
  });
}

async function login(): Promise<string> {
  const res = await loginRequest(config.dashboardPassword);
  expect(res.status).toBe(200);
  return res.headers.get('set-cookie')!.split(';')[0]!;
}

describe('http server', () => {
  it('serves /healthz without auth', async () => {
    expect((await fetch(`http://${base}/healthz`)).status).toBe(200);
  });

  it('protects /api/* until login', async () => {
    expect((await fetch(`http://${base}/api/session`)).status).toBe(401);
    const cookie = await login();
    expect((await fetch(`http://${base}/api/session`, { headers: { cookie } })).status).toBe(200);
  });

  it('rejects a wrong password and sets HttpOnly SameSite=Strict on success', async () => {
    expect((await loginRequest('nope')).status).toBe(401);
    const ok = await loginRequest(config.dashboardPassword);
    expect(ok.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict/);
  });

  it('blocks cross-origin state-changing requests and sends security headers', async () => {
    const res = await fetch(`http://${base}/api/login`, {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      body: JSON.stringify({ password: config.dashboardPassword }),
    });
    expect(res.status).toBe(403);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('rate limits login by socket address when proxy headers are not trusted', async () => {
    const own = createHttpServer({ config, webRoot: 'does-not-exist' }); // separate limiter so other tests keep their budget
    await new Promise<void>((resolve) => own.listen(0, resolve));
    const url = `http://127.0.0.1:${(own.address() as AddressInfo).port}/api/login`;
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await fetch(url, { method: 'POST', headers: { 'x-forwarded-for': `10.0.0.${i}` }, body: JSON.stringify({ password: 'wrong' }) });
      statuses.push(res.status);
    }
    own.close();
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
  });

  it('survives a malformed websocket upgrade target and rejects cross-origin upgrades', async () => {
    const { connect } = await import('node:net');
    const [host, port] = base.split(':') as [string, string];
    const raw = await new Promise<string>((resolve) => {
      const sock = connect(Number(port), host, () =>
        sock.write('GET //[ HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n'),
      );
      let data = '';
      sock.on('data', (d) => (data += d));
      sock.on('close', () => resolve(data));
      sock.on('error', () => resolve(data));
    });
    expect(raw).toMatch(/^HTTP\/1.1 (400|401)/);
    expect((await fetch(`http://${base}/healthz`)).status).toBe(200);

    const cookie = await login();
    const evil = new WebSocket(`ws://${base}/ws`, { headers: { cookie, origin: 'https://evil.example' } });
    const rejected = await new Promise<boolean>((resolve) => {
      evil.on('open', () => resolve(false));
      evil.on('error', () => resolve(true));
    });
    expect(rejected).toBe(true);
  });

  it('rejects unauthenticated websocket upgrades and delivers broadcasts to authenticated ones', async () => {
    const anon = new WebSocket(`ws://${base}/ws`);
    await new Promise<void>((resolve) => anon.on('error', () => resolve()));

    const cookie = await login();
    const ws = new WebSocket(`ws://${base}/ws`, { headers: { cookie } });
    await new Promise<void>((resolve) => ws.on('open', () => resolve()));
    const received = new Promise<{ topic: string; data: unknown }>((resolve) =>
      ws.on('message', (m) => resolve(JSON.parse(String(m)))),
    );
    hub.broadcast('cycle', { n: 1 });
    expect(await received).toMatchObject({ topic: 'cycle', data: { n: 1 } });
    ws.close();
  });
});
