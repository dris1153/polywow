// npm run demo:roundtrip  (OKX DEMO only) - drives the real execution code against the real demo API with the smallest possible size:
//  1. a resting post-only entry with attached SL/TP expires and is cancelled,
//  2. a filled entry becomes an open trade, its exchange-side stop is repaired when removed, break-even amends the real algo,
//  3. the kill switch closes it and the realized PnL is read back.
// Run it only while the momentum forward test is not rebalancing: both use the same demo account. Uses a throw-away in-memory ledger.
import { existsSync } from 'node:fs';
import { loadConfig } from '../src/server/config';
import { openDatabase } from '../src/server/db/database';
import { TradeStore } from '../src/server/db/trade-store';
import { entryClientOrderId } from '../src/server/execution/client-order-id';
import { eventFactory, portOf } from '../src/server/execution/execution-port';
import { killAll } from '../src/server/execution/kill-switch';
import { OrderExecutor, toTick } from '../src/server/execution/order-executor';
import { PositionManager } from '../src/server/execution/position-manager';
import { OkxClientHub } from '../src/server/okx/okx-client-hub';
import type { Candidate } from '../src/shared/decision-types';

if (existsSync('.env')) process.loadEnvFile('.env');
const config = loadConfig();
if (config.okxEnv !== 'demo') throw new Error('The roundtrip runs on the demo account only (OKX_ENV=demo)');

const INST = process.argv[2] ?? 'BTC-USDT-SWAP';
const HOUR = 3_600_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) process.exitCode = 1;
};

const hub = new OkxClientHub(config);
const db = openDatabase(':memory:');
try {
  const clients = await hub.start('demo');
  const port = portOf(clients);
  const store = new TradeStore(db);
  const spec = (await port.specs()).get(INST)!;
  const last = (await clients.market.tickers()).find((t) => t.instId === INST)!.last;
  if ((await port.positions()).some((p) => p.instId === INST && p.pos !== 0)) throw new Error(`${INST} already has a position on the demo account; pick another instrument`);

  let clock = Date.now();
  const make = eventFactory('demo', () => clock);
  const manager = new PositionManager({ port, store, make, now: () => clock });
  const executor = new OrderExecutor(port, store, () => clock);
  const candle = Math.floor(clock / HOUR) * HOUR - HOUR;
  const cand = (over: Partial<Candidate>): Candidate => ({ instId: INST, direction: 'long', setup: 'trend_pullback', entry: last, stopLoss: last * 0.98, takeProfit: last * 1.04, rr: 2, score: 70, scoreBreakdown: {}, facts: [], candleTs: candle, ...over });

  console.log('--- 1. resting post-only entry that never fills');
  const resting = await executor.enter({ candidate: cand({ entry: last * 0.95, stopLoss: last * 0.93, takeProfit: last * 1.0 }), cycleId: 'rt1', contracts: spec.minSz, riskUsd: 0, sizeMult: 1, spec });
  check(resting.ok && !resting.duplicate, 'entry accepted by OKX');
  console.log((await manager.tick()).map((e) => e.reasonText));
  check(store.active('demo').length === 1 && store.active('demo')[0]!.status === 'pending', 'trade is pending and the order is live');
  clock = candle + 4 * HOUR; // past the 2-bar validity
  await manager.tick();
  await sleep(1500);
  console.log((await manager.tick()).map((e) => e.reasonText));
  check(store.recent('demo', 1)[0]!.status === 'expired', 'unfilled entry was cancelled and recorded as expired');

  console.log('--- 2. filled entry: an open trade with an exchange-side stop');
  clock = Date.now();
  const clOrdId = entryClientOrderId('demo', INST, candle - HOUR, 'long');
  // A resting post-only cannot be made to fill on demand, so the market fill is sent directly; everything after it is the real engine code.
  await port.setLeverage(INST);
  const ack = await port.place({
    instId: INST, tdMode: 'isolated', side: 'buy', ordType: 'market', sz: String(spec.minSz), clOrdId,
    attachAlgoOrds: [{ slTriggerPx: toTick(last * 0.98, spec.tickSz, 'down'), slOrdPx: '-1', slTriggerPxType: 'mark', tpTriggerPx: toTick(last * 1.04, spec.tickSz), tpOrdPx: '-1', tpTriggerPxType: 'mark' }],
  });
  // R = 1% and the entry sits 1.5% below the market, so the mark is already above +1R (entry + R = market - 0.5%) and break-even must trigger.
  const t = store.insert({ env: 'demo', instId: INST, direction: 'long', cycleId: 'rt2', candleTs: candle - HOUR, clOrdId, contracts: spec.minSz, entry: last * 0.985, stopLoss: last * 0.975, takeProfit: last * 1.04, ctVal: spec.ctVal, sizeMult: 1, riskUsd: 0, expiresAt: clock + 2 * HOUR, createdAt: clock - 1000 });
  store.update(t.id, { ordId: ack.ordId });
  await sleep(1500);
  console.log((await manager.tick()).map((e) => e.reasonText));
  check(store.get(t.id)!.status === 'open', 'fill recorded, trade is open');
  check((await port.algos()).some((a) => a.instId === INST && a.slTriggerPx), 'attached stop exists on the exchange as an algo order');

  console.log('--- 3. break-even amends the real algo; a removed stop is placed again');
  console.log((await manager.tick()).map((e) => e.reasonText));
  check(store.get(t.id)!.beMoved, 'break-even moved the stop');
  const algo = (await port.algos()).find((a) => a.instId === INST)!;
  check(Math.abs(Number(algo.slTriggerPx) - Number(toTick(last * 0.985, spec.tickSz))) < spec.tickSz * 2, `exchange stop is now at the entry (${algo.slTriggerPx})`);
  await clients.trade.cancelAlgos([{ algoId: algo.algoId, instId: INST }]);
  console.log((await manager.tick()).map((e) => `${e.reasonCode}: ${e.reasonText}`));
  check((await port.algos()).some((a) => a.instId === INST && a.slTriggerPx), 'the missing stop was placed again');

  console.log('--- 4. kill switch');
  const result = await killAll({ port, store, manager, make, now: () => clock });
  console.log(result.events.map((e) => `${e.reasonCode}: ${e.reasonText}`));
  check(result.flat, 'everything closed');
  check((await port.positions()).every((p) => p.instId !== INST || p.pos === 0), 'no position left on the exchange');
  check((await port.algos()).every((a) => a.instId !== INST), 'no algo orders left');
  await sleep(2000);
  await manager.tick(); // positions-history can lag the exit; the manager fills the PnL in on a later tick
  const closed = store.get(t.id)!;
  check(closed.status === 'closed' && closed.pnlUsd !== null, `trade closed (${closed.closeReason}), realized PnL ${closed.pnlUsd} USDT read back from positions-history`);
} finally {
  hub.close();
  db.close();
}
