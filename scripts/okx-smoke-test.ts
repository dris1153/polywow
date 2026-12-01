// Real-API smoke test: npm run okx:smoke [-- --order-check]. --order-check places and cancels a far-from-market order, demo only.
import { existsSync } from 'node:fs';
import { loadConfig } from '../src/server/config';
import { OkxClientHub } from '../src/server/okx/okx-client-hub';
import type { OkxClients } from '../src/server/okx/okx-client-hub';
import type { WsKind } from '../src/server/okx/okx-ws-manager';
import { parseCandleRow } from '../src/server/okx/okx-types';

if (existsSync('.env')) process.loadEnvFile('.env');

const step = (name: string, detail: unknown) => console.log(`✓ ${name}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);

function waitForPush(clients: OkxClients, kind: WsKind, channel: string, ms = 20_000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${kind}/${channel} push within ${ms}ms`)), ms);
    clients.ws.on('message', (m: { kind: WsKind; arg: { channel: string }; data: unknown[] }) => {
      if (m.kind === kind && m.arg.channel === channel) {
        clearTimeout(timer);
        resolve(m.data[0]);
      }
    });
    clients.ws.on('okx-error', (e: { kind: WsKind; code: string; msg: string }) => {
      if (e.kind === kind) {
        clearTimeout(timer);
        reject(new Error(`WS ${kind} error ${e.code}: ${e.msg}`));
      }
    });
  });
}

async function readOnlyChecks(c: OkxClients) {
  const offset = await c.rest.syncTime();
  step('server time offset ms', String(offset));

  const instruments = (await c.market.instruments()).filter((i) => i.settleCcy === 'USDT' && i.state === 'live');
  step('USDT live swaps', String(instruments.length));
  const btc = instruments.find((i) => i.instId === 'BTC-USDT-SWAP')!;
  step('BTC-USDT-SWAP', { ctVal: btc.ctVal, lotSz: btc.lotSz, minSz: btc.minSz, tickSz: btc.tickSz, maxLever: btc.maxLever });

  const ticker = (await c.market.tickers()).find((t) => t.instId === 'BTC-USDT-SWAP')!;
  step('BTC ticker', { last: ticker.last, quoteVol24hUsdt: Math.round(ticker.volContracts24h * btc.ctVal * ticker.last) });

  for (const bar of ['1H', '4H'] as const) {
    const candles = await c.market.candles('BTC-USDT-SWAP', bar, 3);
    step(`candles ${bar}`, candles.map((x) => `${new Date(x.ts).toISOString()} close=${x.close} confirmed=${x.confirmed}`));
  }
  step('funding', await c.market.fundingRate('BTC-USDT-SWAP'));
  step('history candles (limit 100)', String((await c.market.historyCandles('BTC-USDT-SWAP', '1H')).length));

  const config = await c.account.config();
  step('account config', { acctLv: config.acctLv, posMode: config.posMode });
  const balance = await c.account.balance();
  step('balance', { totalEqUsd: balance.totalEq, ccys: balance.details.map((d) => `${d.ccy}:${d.availBal ?? 'n/a'}`) });
  step('open swap positions', String((await c.account.positions()).length));
  return { btc, ticker, config };
}

async function wsChecks(c: OkxClients) {
  c.ws.subscribe('public', [{ channel: 'tickers', instId: 'BTC-USDT-SWAP' }]);
  c.ws.subscribe('business', [{ channel: 'candle1H', instId: 'BTC-USDT-SWAP' }]);
  c.ws.subscribe('private', [{ channel: 'account' }]);
  const [tick, candle, account] = await Promise.all([
    waitForPush(c, 'public', 'tickers'),
    waitForPush(c, 'business', 'candle1H'),
    waitForPush(c, 'private', 'account'),
  ]);
  step('ws public tickers', { last: (tick as { last: string }).last });
  step('ws business candle1H', parseCandleRow(candle as string[]));
  step('ws private account (login ok)', { keys: Object.keys(account as object).slice(0, 4) });
}

async function orderCheck(c: OkxClients, ctx: Awaited<ReturnType<typeof readOnlyChecks>>) {
  if (c.env !== 'demo') throw new Error('--order-check is demo only');
  if (ctx.config.posMode !== 'net_mode') throw new Error(`posMode is ${ctx.config.posMode}; switch the demo account to net_mode first`);
  const { btc, ticker } = ctx;
  const round = (v: number) => (Math.round(v / btc.tickSz) * btc.tickSz).toFixed(String(btc.tickSz).split('.')[1]?.length ?? 0);
  const px = round(ticker.last * 0.5);
  const clOrdId = `smoke${Date.now()}`;
  const ack = await c.trade.placeOrder({
    instId: btc.instId,
    tdMode: 'isolated',
    side: 'buy',
    ordType: 'post_only',
    sz: String(btc.minSz),
    px,
    clOrdId,
    attachAlgoOrds: [{ slTriggerPx: round(ticker.last * 0.4), slOrdPx: '-1', slTriggerPxType: 'mark' }],
  });
  step('placeOrder (post_only + attached SL)', { ordId: ack.ordId, sCode: ack.sCode });
  const pending = await c.trade.pendingOrders('SWAP', btc.instId);
  step('pendingOrders contains it', String(pending.some((o) => o.clOrdId === clOrdId)));
  step('pending order attachAlgoOrds', pending.find((o) => o.clOrdId === clOrdId)?.attachAlgoOrds ?? 'n/a');
  step('cancelOrder', (await c.trade.cancelOrder({ instId: btc.instId, clOrdId })).sCode);
}

const config = loadConfig();
const hub = new OkxClientHub(config, () => ({ allowed: true, reason: 'read-only script' }));
try {
  const clients = await hub.start(config.okxEnv);
  console.log(`env=${clients.env} rest=${clients.rest.environment.restHost}`);
  const ctx = await readOnlyChecks(clients);
  await wsChecks(clients);
  if (process.argv.includes('--order-check')) await orderCheck(clients, ctx);
  console.log('SMOKE OK');
} catch (err) {
  console.error('SMOKE FAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  hub.close();
}
