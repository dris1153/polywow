import { describe, expect, it } from 'vitest';
import { openDatabase } from '../db/database';
import { TradeStore } from '../db/trade-store';
import { OkxAmbiguousError } from '../okx/okx-rest-client';
import { candidate } from '../ai/ai-test-helpers';
import { entryClientOrderId } from './client-order-id';
import { FakeExchange } from './execution-fake';
import { OrderExecutor, toTick } from './order-executor';

const T = Date.UTC(2026, 11, 2, 10);
const HOUR = 3_600_000;

function setup() {
  const ex = new FakeExchange(() => T + HOUR);
  const store = new TradeStore(openDatabase(':memory:'));
  return { ex, store, executor: new OrderExecutor(ex, store, () => T + HOUR + 10_000) };
}
const plan = (over = {}) => ({ candidate: candidate({ candleTs: T, entry: 100.004, stopLoss: 98.126, takeProfit: 104.01 }), cycleId: 'c1', contracts: 50, riskUsd: 100, sizeMult: 1, ...over });
const spec = () => new FakeExchange().specMap.get('ETH-USDT-SWAP')!;

describe('toTick', () => {
  it('rounds on the tick grid, and stops can be pushed away from the entry', () => {
    expect(toTick(100.004, 0.01)).toBe('100.00');
    expect(toTick(98.126, 0.01, 'down')).toBe('98.12');
    expect(toTick(102.121, 0.01, 'up')).toBe('102.13');
    expect(toTick(0.00012345, 0.0000001, 'down')).toBe('0.0001234');
  });
});

describe('OrderExecutor', () => {
  it('persists the trade, then places a post-only entry with an exchange-side stop and target', async () => {
    const { ex, store, executor } = setup();
    const res = await executor.enter({ ...plan(), spec: spec() });
    expect(res).toMatchObject({ ok: true, duplicate: false });
    expect(ex.placed).toHaveLength(1);
    expect(ex.placed[0]).toMatchObject({
      instId: 'ETH-USDT-SWAP', tdMode: 'isolated', side: 'buy', ordType: 'post_only', sz: '50', px: '100.00', clOrdId: entryClientOrderId('demo', 'ETH-USDT-SWAP', T, 'long'),
      attachAlgoOrds: [{ slTriggerPx: '98.12', slOrdPx: '-1', slTriggerPxType: 'mark', tpTriggerPx: '104.01', tpOrdPx: '-1', tpTriggerPxType: 'mark' }],
    });
    const [trade] = store.active('demo');
    expect(trade).toMatchObject({ status: 'pending', contracts: 50, expiresAt: T + 3 * HOUR });
    expect(trade!.ordId).toBeTruthy();
  });

  it('sells for a short and rounds its stop upward, away from the entry', async () => {
    const { ex, executor } = setup();
    await executor.enter({ ...plan({ candidate: candidate({ direction: 'short', candleTs: T, entry: 100, stopLoss: 102.121, takeProfit: 96 }) }), spec: spec() });
    expect(ex.placed[0]).toMatchObject({ side: 'sell', attachAlgoOrds: [{ slTriggerPx: '102.13', tpTriggerPx: '96.00' }] });
  });

  it('never sends a second order for the same signal', async () => {
    const { ex, executor } = setup();
    await executor.enter({ ...plan(), spec: spec() });
    const again = await executor.enter({ ...plan(), cycleId: 'c2', spec: spec() });
    expect(again).toMatchObject({ ok: true, duplicate: true });
    expect(ex.placed).toHaveLength(1);
  });

  it('marks the trade failed when OKX rejects the order, and does not retry', async () => {
    const { ex, store, executor } = setup();
    ex.failPlace = new Error('51124 post-only order would take liquidity');
    const res = await executor.enter({ ...plan(), spec: spec() });
    expect(res).toMatchObject({ ok: false, reasonCode: 'ORDER_REJECTED' });
    expect(store.active('demo')).toHaveLength(0);
    expect(store.recent('demo', 1)[0]).toMatchObject({ status: 'failed', note: expect.stringContaining('51124') });
    expect(ex.placed).toHaveLength(0);
  });

  it('keeps the trade pending when the outcome is unknown, so the manager resolves it by clOrdId', async () => {
    const { ex, store, executor } = setup();
    ex.failPlace = new OkxAmbiguousError('/api/v5/trade/order', new Error('socket hang up'));
    const res = await executor.enter({ ...plan(), spec: spec() });
    expect(res).toMatchObject({ ok: true });
    expect(store.active('demo')).toHaveLength(1);
    expect(store.active('demo')[0]!.note).toContain('outcome unknown');
  });
});
