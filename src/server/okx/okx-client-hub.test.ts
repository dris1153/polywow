import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OkxClientHub } from './okx-client-hub';

// Local server answering the exchange-time call; the hub and clients are the real code.
let server: Server;
let config: ConstructorParameters<typeof OkxClientHub>[0];

beforeAll(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ code: '0', msg: '', data: [{ ts: String(Date.now()) }] }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const creds = { apiKey: 'k', apiSecret: 's', passphrase: 'p' };
  config = { okxRestHost: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, okxCredentials: { demo: creds, live: creds } };
});
afterAll(() => server.close());

const allow = () => ({ allowed: true, reason: 'ok' });

describe('OkxClientHub', () => {
  it('disposes the previous client set on switch so a cached reference cannot trade', async () => {
    const hub = new OkxClientHub(config, allow);
    const demo = await hub.start('demo');
    const live = await hub.switchTo('live');
    expect(hub.clients.env).toBe('live');
    await expect(demo.market.tickers()).rejects.toThrow(/disposed/);
    expect(() => demo.ws.subscribe('public', [{ channel: 'tickers', instId: 'X' }])).toThrow(/closed/);
    expect(live.rest.environment.extraHeaders).toEqual({});
    hub.close();
    await expect(live.market.tickers()).rejects.toThrow(/disposed/);
    expect(() => hub.clients).toThrow(/not started/);
  });

  it('keeps the previous clients when a switch fails', async () => {
    const hub = new OkxClientHub({ ...config, okxCredentials: { ...config.okxCredentials, live: null } }, allow);
    await hub.start('demo');
    await expect(hub.switchTo('live')).rejects.toThrow(/Missing OKX credentials/);
    expect(hub.clients.env).toBe('demo');
    await expect(hub.clients.rest.syncTime()).resolves.toBeTypeOf('number');
    hub.close();
  });

  it('lets only the latest of concurrent starts win and disposes the loser', async () => {
    const hub = new OkxClientHub(config, allow);
    const results = await Promise.allSettled([hub.start('demo'), hub.start('live')]);
    expect(results[0]!.status).toBe('rejected');
    expect(results[1]!.status).toBe('fulfilled');
    expect(hub.clients.env).toBe('live');
    hub.close();
  });

  it('refuses live without a passing gate: no guard, a failing guard, and on every switch', async () => {
    await expect(new OkxClientHub(config).start('live')).rejects.toThrow(/Live trading is blocked: no gate configured/);

    let verdict = { allowed: false, reason: 'backtest FAIL' };
    const hub = new OkxClientHub(config, () => verdict);
    await expect(hub.start('live')).rejects.toThrow(/backtest FAIL/);
    await hub.start('demo'); // demo never needs the gate
    await expect(hub.switchTo('live')).rejects.toThrow(/backtest FAIL/);
    expect(hub.clients.env).toBe('demo');

    verdict = { allowed: true, reason: 'ok' };
    await hub.switchTo('live');
    hub.close();
  });

  it('re-checks the gate before every live entry order but never blocks cancels', async () => {
    let verdict = { allowed: true, reason: 'ok' };
    const hub = new OkxClientHub(config, () => verdict);
    const { trade } = await hub.start('live');
    verdict = { allowed: false, reason: 'config changed' };

    const order = { instId: 'BTC-USDT-SWAP', tdMode: 'isolated', side: 'buy', ordType: 'post_only', sz: '1', px: '1', clOrdId: 'abc123' } as const;
    await expect(trade.placeOrder(order)).rejects.toThrow(/config changed/); // rejected before any network call
    // A cancel still reaches the exchange (the local stub acknowledges it): emergency exits are never gated.
    await expect(trade.cancelOrder({ instId: 'BTC-USDT-SWAP', clOrdId: 'abc123' })).resolves.toBeDefined();
    hub.close();
  });
});
