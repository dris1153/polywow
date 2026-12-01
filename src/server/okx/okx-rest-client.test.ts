import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildOkxEnvironment } from './okx-environment';
import { OkxAmbiguousError, OkxApiError, OkxRestClient } from './okx-rest-client';
import { OkxRateLimiter } from './okx-rate-limiter';
import { signRest } from './okx-signer';

// A real local HTTP server speaking the OKX envelope; the client under test is unmodified.
type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void;
let handler: Handler = () => {};
let server: Server;
let baseUrl = '';
const seen: { url: string; headers: IncomingMessage['headers']; body: string }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ url: req.url!, headers: req.headers, body });
      handler(req, res, body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const reply = (res: ServerResponse, json: unknown, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(json));
};

function makeClient(env: 'demo' | 'live') {
  const creds = { apiKey: 'key', apiSecret: 'secret', passphrase: 'pass' };
  const environment = { ...buildOkxEnvironment({ okxRestHost: 'https://openapi.okx.com', okxCredentials: { demo: creds, live: creds } }, env), restHost: baseUrl };
  return new OkxRestClient(environment, new OkxRateLimiter({}, { max: 1000, windowMs: 1000 }));
}

describe('OkxRestClient', () => {
  it('signs private GETs over path+query and sends the demo header only in demo', async () => {
    seen.length = 0;
    handler = (_req, res) => reply(res, { code: '0', msg: '', data: [{ ok: 1 }] });

    await makeClient('demo').get('/api/v5/account/balance', { ccy: 'BTC', skip: undefined }, true);
    const demo = seen[0]!;
    expect(demo.url).toBe('/api/v5/account/balance?ccy=BTC');
    expect(demo.headers['x-simulated-trading']).toBe('1');
    expect(demo.headers['ok-access-key']).toBe('key');
    expect(demo.headers['ok-access-passphrase']).toBe('pass');
    const ts = demo.headers['ok-access-timestamp'] as string;
    expect(ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(demo.headers['ok-access-sign']).toBe(signRest('secret', ts, 'GET', '/api/v5/account/balance?ccy=BTC'));

    await makeClient('live').get('/api/v5/account/balance', undefined, true);
    expect(seen[1]!.headers['x-simulated-trading']).toBeUndefined();
  });

  it('does not send credentials on public requests', async () => {
    seen.length = 0;
    handler = (_req, res) => reply(res, { code: '0', msg: '', data: [] });
    await makeClient('live').get('/api/v5/public/time');
    expect(seen[0]!.headers['ok-access-key']).toBeUndefined();
  });

  it('signs POST bodies and surfaces per-order sCode/sMsg', async () => {
    seen.length = 0;
    handler = (_req, res) => reply(res, { code: '1', msg: 'All operations failed', data: [{ sCode: '51008', sMsg: 'Insufficient margin' }] });
    const client = makeClient('demo');
    const err = await client.post('/api/v5/trade/order', { instId: 'BTC-USDT-SWAP' }, { expiresInMs: 5000 }).catch((e) => e);
    expect(err).toBeInstanceOf(OkxApiError);
    expect(err).toMatchObject({ code: '1', sCode: '51008', sMsg: 'Insufficient margin' });
    const req = seen[0]!;
    expect(req.body).toBe('{"instId":"BTC-USDT-SWAP"}');
    expect(Math.abs(Number(req.headers['exptime']) - (Date.now() + 5000))).toBeLessThan(1000);
    expect(req.headers['ok-access-sign']).toBe(signRest('secret', req.headers['ok-access-timestamp'] as string, 'POST', '/api/v5/trade/order', req.body));
    expect(seen).toHaveLength(1); // POST is never retried
  });

  it('retries GETs on 5xx and rate-limit code but not on other API errors', async () => {
    seen.length = 0;
    let calls = 0;
    handler = (_req, res) => {
      calls++;
      if (calls === 1) return reply(res, { code: '50011', msg: 'Rate limit' });
      if (calls === 2) return void res.writeHead(502).end('bad gateway');
      reply(res, { code: '0', msg: '', data: [{ ok: true }] });
    };
    expect(await makeClient('demo').get('/api/v5/market/tickers')).toEqual([{ ok: true }]);
    expect(calls).toBe(3);

    calls = 0;
    handler = (_req, res) => {
      calls++;
      reply(res, { code: '51000', msg: 'Parameter error', data: [] });
    };
    await expect(makeClient('demo').get('/api/v5/market/candles')).rejects.toMatchObject({ code: '51000' });
    expect(calls).toBe(1);
  });

  it('classifies POST transport failures, 5xx and bad bodies as ambiguous, explicit rejections as API errors', async () => {
    const client = makeClient('demo');
    handler = (_req, res) => void res.writeHead(502).end('<html>bad gateway</html>');
    await expect(client.post('/api/v5/trade/order', {})).rejects.toBeInstanceOf(OkxAmbiguousError);

    handler = (_req, res) => reply(res, { code: '50001', msg: 'System busy', data: [] }, 503);
    await expect(client.post('/api/v5/trade/order', {})).rejects.toBeInstanceOf(OkxAmbiguousError);

    handler = (req) => void req.socket.destroy();
    await expect(client.post('/api/v5/trade/order', {})).rejects.toBeInstanceOf(OkxAmbiguousError);

    handler = (_req, res) => reply(res, { code: '51008', msg: 'x', data: [{ sCode: '51008', sMsg: 'margin' }] }, 200);
    await expect(client.post('/api/v5/trade/order', {})).rejects.toBeInstanceOf(OkxApiError);
  });

  it('retries GETs on HTTP 5xx JSON envelopes and resyncs the clock once on 50102', async () => {
    let calls = 0;
    handler = (_req, res) => {
      calls++;
      if (calls === 1) return reply(res, { code: '50001', msg: 'busy', data: [] }, 503);
      reply(res, { code: '0', msg: '', data: [{ ok: true }] });
    };
    expect(await makeClient('demo').get('/api/v5/market/tickers')).toEqual([{ ok: true }]);
    expect(calls).toBe(2);

    const paths: string[] = [];
    let skewFixed = false;
    handler = (req, res) => {
      paths.push(req.url!);
      if (req.url!.startsWith('/api/v5/public/time')) {
        skewFixed = true;
        return reply(res, { code: '0', msg: '', data: [{ ts: String(Date.now()) }] });
      }
      if (!skewFixed) return reply(res, { code: '50102', msg: 'Timestamp request expired', data: [] });
      reply(res, { code: '0', msg: '', data: [{ ok: 1 }] });
    };
    expect(await makeClient('demo').get('/api/v5/account/balance', undefined, true)).toEqual([{ ok: 1 }]);
    expect(paths).toEqual(['/api/v5/account/balance', '/api/v5/public/time', '/api/v5/account/balance']);
  });

  it('refuses every request after dispose', async () => {
    handler = (_req, res) => reply(res, { code: '0', msg: '', data: [] });
    const client = makeClient('demo');
    client.dispose();
    seen.length = 0;
    await expect(client.get('/api/v5/market/tickers')).rejects.toThrow(/disposed/);
    await expect(client.post('/api/v5/trade/order', {})).rejects.toThrow(/disposed/);
    expect(seen).toHaveLength(0);
  });

  it('syncTime stores the server offset used for timestamps', async () => {
    const skewMs = 20_000;
    handler = (_req, res) => reply(res, { code: '0', msg: '', data: [{ ts: String(Date.now() + skewMs) }] });
    const client = makeClient('demo');
    const offset = await client.syncTime();
    expect(Math.abs(offset - skewMs)).toBeLessThan(500);
    expect(Math.abs(client.nowMs() - (Date.now() + skewMs))).toBeLessThan(500);
  });
});
