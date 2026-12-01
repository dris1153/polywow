import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../db/database';
import { TradeStore } from '../db/trade-store';
import { candidate } from '../ai/ai-test-helpers';
import { FakeExchange } from './execution-fake';
import { eventFactory, portOf } from './execution-port';
import { OrderExecutor } from './order-executor';
import { PositionManager, TIME_STOP_BARS } from './position-manager';

const HOUR = 3_600_000;
const T = Date.UTC(2026, 11, 2, 10);

/** A long ETH entry 100 / stop 98 / target 104, already sent. Returns handles to drive the clock and the exchange. */
async function setup() {
  const clock = { t: T + HOUR + 10_000 };
  const ex = new FakeExchange(() => clock.t);
  const store = new TradeStore(openDatabase(':memory:'));
  const spec = ex.specMap.get('ETH-USDT-SWAP')!;
  await new OrderExecutor(ex, store, () => clock.t).enter({ candidate: candidate({ candleTs: T }), cycleId: 'c1', contracts: 50, riskUsd: 100, sizeMult: 1, spec });
  const manager = new PositionManager({ port: ex, store, make: eventFactory('demo', () => clock.t), now: () => clock.t });
  const clOrdId = [...ex.orders.keys()][0]!;
  return { clock, ex, store, manager, clOrdId, trade: () => store.recent('demo', 1)[0]! };
}
const codes = (events: { reasonCode: string }[]) => events.map((e) => e.reasonCode);

describe('PositionManager: entry', () => {
  it('turns a filled entry into an open trade', async () => {
    const { ex, manager, clOrdId, trade, clock } = await setup();
    expect(await manager.tick()).toEqual([]); // still resting
    clock.t += 5 * 60_000;
    ex.fill(clOrdId, 100);
    expect(codes(await manager.tick())).toEqual(['ORDER_FILLED']);
    expect(trade()).toMatchObject({ status: 'open', fillPx: 100, fillSz: 50 });
  });

  it('cancels an entry that has not filled within 2 bars, then records it as expired', async () => {
    const { ex, manager, clock, trade, clOrdId } = await setup();
    clock.t = T + 3 * HOUR + 1;
    await manager.tick();
    expect(ex.cancelled).toEqual([clOrdId]);
    expect(codes(await manager.tick())).toEqual(['ORDER_EXPIRED']);
    expect(trade()).toMatchObject({ status: 'expired' });
  });

  it('keeps a partial fill that was cancelled at expiry', async () => {
    const { ex, manager, clock, trade, clOrdId } = await setup();
    ex.fill(clOrdId, 100, 20);
    ex.orders.get(clOrdId)!.state = 'canceled';
    await manager.tick();
    expect(trade()).toMatchObject({ status: 'open', fillSz: 20 });
    clock.t += 1;
  });

  it('fails a trade whose order never reached OKX, after a grace period', async () => {
    const { ex, manager, clock, trade, clOrdId } = await setup();
    ex.orders.delete(clOrdId);
    expect(await manager.tick()).toEqual([]);
    clock.t += 3 * 60_000;
    expect(codes(await manager.tick())).toEqual(['ORDER_REJECTED']);
    expect(trade().status).toBe('failed');
  });
});

describe('PositionManager: open positions', () => {
  async function open() {
    const h = await setup();
    h.ex.fill(h.clOrdId, 100);
    await h.manager.tick();
    return h;
  }

  it('does nothing while the stop is on the exchange', async () => {
    const { manager } = await open();
    expect(await manager.tick()).toEqual([]);
  });

  it('places the stop and target again when the exchange has none', async () => {
    const { ex, manager } = await open();
    ex.algoList = [];
    expect(codes(await manager.tick())).toEqual(['SL_MISSING_FIXED']);
    expect(ex.placedAlgos[0]).toMatchObject({ instId: 'ETH-USDT-SWAP', side: 'sell', ordType: 'oco', sz: '50', reduceOnly: true, slTriggerPx: '98.00', tpTriggerPx: '104.00' });
    expect(await manager.tick()).toEqual([]);
  });

  it('closes the position when no stop can be placed: never leaves it naked', async () => {
    const { ex, manager } = await open();
    ex.algoList = [];
    ex.failAlgo = true;
    const events = await manager.tick();
    expect(codes(events)).toEqual(['SL_MISSING_FIXED']);
    expect(events[0]!.outcome).toBe('error');
    expect(ex.closed).toEqual(['ETH-USDT-SWAP']);
  });

  it('moves the stop to the entry once at +1R, and only once', async () => {
    const { ex, manager, trade } = await open();
    ex.mark('ETH-USDT-SWAP', 101.9);
    expect(await manager.tick()).toEqual([]);
    ex.mark('ETH-USDT-SWAP', 102);
    expect(codes(await manager.tick())).toEqual(['BE_MOVED']);
    expect(ex.amended[0]).toMatchObject({ instId: 'ETH-USDT-SWAP', newSlTriggerPx: '100.00', newSlOrdPx: '-1', newSlTriggerPxType: 'mark' });
    expect(trade().beMoved).toBe(true);
    expect(await manager.tick()).toEqual([]);
    expect(ex.amended).toHaveLength(1);
  });

  it('handles shorts: break-even when the mark falls by 1R', async () => {
    const h = await setup();
    h.store.update(h.trade().id, { status: 'failed' });
    const short = candidate({ direction: 'short', candleTs: T + HOUR, entry: 100, stopLoss: 102, takeProfit: 96 });
    await new OrderExecutor(h.ex, h.store, () => h.clock.t).enter({ candidate: short, cycleId: 'c2', contracts: 10, riskUsd: 20, sizeMult: 1, spec: h.ex.specMap.get('ETH-USDT-SWAP')! });
    h.ex.fill([...h.ex.orders.keys()][1]!, 100);
    await h.manager.tick();
    h.ex.mark('ETH-USDT-SWAP', 98);
    expect(codes(await h.manager.tick())).toEqual(['BE_MOVED']);
  });

  it(`closes at market after ${TIME_STOP_BARS} bars, then records the exit`, async () => {
    const { ex, manager, clock, trade } = await open();
    clock.t += TIME_STOP_BARS * HOUR;
    expect(codes(await manager.tick())).toEqual(['TIME_STOP']);
    expect(ex.closed).toEqual(['ETH-USDT-SWAP']);
    expect(codes(await manager.tick())).toEqual(['POSITION_CLOSED']);
    expect(trade()).toMatchObject({ status: 'closed', closeReason: 'TIME' });
  });

  it.each([
    ['target', 104, 200, 'TP'],
    ['stop', 98, -100, 'SL'],
    ['an unexpected price', 99.1, -9, 'EXCHANGE'],
  ])('records an exit at the %s with its PnL', async (_n, closePx, pnl, reason) => {
    const { ex, manager, trade } = await open();
    ex.exit('ETH-USDT-SWAP', closePx, pnl);
    const events = await manager.tick();
    expect(codes(events)).toEqual(['POSITION_CLOSED']);
    expect(trade()).toMatchObject({ status: 'closed', closeReason: reason, closePx, pnlUsd: pnl });
  });

  it('fills in the PnL later when positions-history lags the exit', async () => {
    const { ex, manager, trade, clock } = await open();
    ex.held = [];
    ex.algoList = [];
    await manager.tick();
    expect(trade()).toMatchObject({ status: 'closed', pnlUsd: null });
    ex.history.push({ instId: 'ETH-USDT-SWAP', cTime: clock.t, closePx: 104, pnlUsd: 5 });
    await manager.tick();
    expect(trade()).toMatchObject({ pnlUsd: 5, closePx: 104 });
  });

  it('records a break-even exit as BE after the stop was moved', async () => {
    const { ex, manager, trade } = await open();
    ex.mark('ETH-USDT-SWAP', 102);
    await manager.tick();
    ex.exit('ETH-USDT-SWAP', 100, -1);
    await manager.tick();
    expect(trade().closeReason).toBe('BE');
  });
});

describe('responses recorded from the OKX demo API', () => {
  const real = JSON.parse(readFileSync(new URL('./fixtures/demo-okx-responses.json', import.meta.url), 'utf8'));

  it('reads a real filled order and recognises the real attached oco stop (no repair)', async () => {
    const clock = { t: Number(real.filledOrder.fillTime) + 1000 };
    const ex = new FakeExchange(() => clock.t);
    const store = new TradeStore(openDatabase(':memory:'));
    const spec = ex.specMap.get('BTC-USDT-SWAP')!;
    const t = store.insert({ env: 'demo', instId: 'BTC-USDT-SWAP', direction: 'long', cycleId: 'c', candleTs: 0, clOrdId: real.filledOrder.clOrdId, contracts: 0.01, entry: 61000, stopLoss: 55112.6, takeProfit: 67359.9, ctVal: spec.ctVal, sizeMult: 1, riskUsd: 0, expiresAt: clock.t + HOUR, createdAt: clock.t - 5000 });
    ex.order = async () => real.filledOrder;
    ex.algos = async () => [real.ocoAfterFill];
    ex.held = [{ instId: 'BTC-USDT-SWAP', mgnMode: 'isolated', posSide: 'net', pos: 0.01, avgPx: 61184.52, markPx: 61210.28, upl: 0, lever: 3, liqPx: null, margin: null, fundingFee: 0, posId: 'p', cTime: 0, uTime: 0, closeOrderAlgo: [] }];
    const manager = new PositionManager({ port: ex, store, make: eventFactory('demo', () => clock.t), now: () => clock.t });
    expect(codes(await manager.tick())).toEqual(['ORDER_FILLED']);
    expect(store.get(t.id)).toMatchObject({ status: 'open', fillPx: Number(real.filledOrder.avgPx), fillSz: Number(real.filledOrder.accFillSz), filledAt: Number(real.filledOrder.fillTime) });
    expect(await manager.tick()).toEqual([]); // the real oco algo counts as the exchange-side stop
  });

  it('reads the realized PnL from a real positions-history row', async () => {
    const clients = { env: 'demo', account: { positionsHistory: async () => [real.positionsHistoryRow] } } as never;
    expect(await portOf(clients).lastClosed('BTC-USDT-SWAP', 0)).toEqual({ closePx: Number(real.positionsHistoryRow.closeAvgPx), pnlUsd: Number(real.positionsHistoryRow.realizedPnl) });
  });
});
