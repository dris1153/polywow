import { describe, expect, it } from 'vitest';
import { indexPair, priceAt, selectBook, xsConfig, type XsPair } from '../backtest/xs-momentum';
import type { Position } from '../okx/okx-types';
import { candle } from '../strategy/candle-fixtures';
import { contractsFor, planOrders, type Spec } from './xs-plan';

const H = 3_600_000;
const DAY = 24 * H;

describe('contractsFor', () => {
  it('rounds down to the lot size and respects the minimum', () => {
    expect(contractsFor(1000, 2, { ctVal: 10, lotSz: 0.1, minSz: 0.1 })).toBe(50);
    expect(contractsFor(1000, 3, { ctVal: 10, lotSz: 0.1, minSz: 0.1 })).toBe(33.3);
    expect(contractsFor(1000, 300, { ctVal: 1, lotSz: 1, minSz: 1 })).toBe(3);
    expect(contractsFor(10, 300, { ctVal: 1, lotSz: 1, minSz: 1 })).toBeNull();
    expect(contractsFor(1000, 0.0001, { ctVal: 1, lotSz: 0.0001, minSz: 0.0001 })).toBe(10_000_000);
  });
});

function pair(instId: string, drift: number): XsPair {
  const candles = [];
  let price = 100;
  for (let i = 0; i < 40 * 24; i++) {
    const next = price * (1 + drift);
    candles.push(candle(i * H, price, Math.max(price, next), Math.min(price, next), next, 60_000_000 / 24));
    price = next;
  }
  return { instId, candles };
}

const universe = Array.from({ length: 12 }, (_, i) => pair(`P${i}`, (i - 5.5) * 0.00005));
const t = 35 * DAY;
const book = selectBook(universe.map(indexPair), t, xsConfig);
const spec: Spec = { ctVal: 1, lotSz: 1, minSz: 1, maxMktSz: null };
const specs = new Map(universe.map((p) => [p.instId, spec]));
const pos = (instId: string, size: number): Position => ({ instId, pos: size, markPx: 100, avgPx: 100 }) as Position;
const venuePrices = new Map(book.ranked.map((r) => [r.id, priceAt(r.p, t)!]));
const input = { boundaryTs: t, book, specs, equity: 10_000, venuePrices, cfg: xsConfig };
const none = new Set<string>();

describe('planOrders', () => {
  it('opens the whole book on the first rebalance with equal notional per leg', () => {
    const orders = planOrders({ ...input, managed: none, positions: [] });
    expect(orders).toHaveLength(6);
    expect(orders.filter((o) => o.side === 'buy').map((o) => o.instId).sort()).toEqual(['P11', 'P10', 'P9'].sort());
    expect(orders.every((o) => o.kind === 'open' && o.sz > 0 && /^[a-zA-Z0-9]{1,32}$/.test(o.clOrdId))).toBe(true);
    expect(new Set(orders.map((o) => o.clOrdId)).size).toBe(6);
    const first = orders[0]!;
    expect(first.sz * first.refPx).toBeLessThanOrEqual((10_000 * 0.5) / 3);
    expect(first.sz * first.refPx).toBeGreaterThan((10_000 * 0.5) / 3 - first.refPx);
  });

  it('leaves unchanged legs alone, closes dropped ones and flips wrong-side ones', () => {
    const managed = new Set(['P11', 'P3', 'P0', 'P10']);
    const positions = [pos('P11', 40), pos('P3', 25), pos('P0', -30), pos('P10', -20)];
    const orders = planOrders({ ...input, managed, positions });
    const by = (id: string) => orders.filter((o) => o.instId === id);
    expect(by('P11')).toHaveLength(0);
    expect(by('P0')).toHaveLength(0);
    expect(by('P3')).toMatchObject([{ kind: 'close', side: 'sell', sz: 25 }]);
    expect(by('P10').map((o) => [o.kind, o.side])).toEqual([['close', 'buy'], ['open', 'buy']]);
  });

  it('never touches positions outside the previous book and skips foreign positions on target legs', () => {
    const orders = planOrders({ ...input, managed: none, positions: [pos('P5', 99), pos('P9', -7)] });
    expect(orders.find((o) => o.instId === 'P5')).toBeUndefined();
    expect(orders.find((o) => o.instId === 'P9')).toMatchObject({ kind: 'skip', note: expect.stringContaining('foreign') });
  });

  it('does not adopt a same-side leftover position it never opened', () => {
    const orders = planOrders({ ...input, managed: none, positions: [pos('P9', 7)] });
    expect(orders.find((o) => o.instId === 'P9')).toMatchObject({ kind: 'skip', note: expect.stringContaining('foreign') });
  });

  it('closes any position it ever managed, even one that dropped out of the previous book', () => {
    const orders = planOrders({ ...input, managed: new Set(['P4']), positions: [pos('P4', 12)] });
    expect(orders.find((o) => o.instId === 'P4')).toMatchObject({ kind: 'close', side: 'sell', sz: 12 });
  });

  it('skips legs below the minimum order size', () => {
    const tiny = new Map(universe.map((p) => [p.instId, { ctVal: 1000, lotSz: 1, minSz: 1, maxMktSz: null }]));
    const orders = planOrders({ ...input, specs: tiny, managed: none, positions: [] });
    expect(orders.every((o) => o.kind === 'skip')).toBe(true);
  });

  it('skips legs whose venue price is unrelated to the real market or missing', () => {
    const wrong = new Map(venuePrices).set('P11', 0.0011);
    wrong.delete('P0');
    const orders = planOrders({ ...input, venuePrices: wrong, managed: none, positions: [] });
    expect(orders.find((o) => o.instId === 'P11')).toMatchObject({ kind: 'skip', note: expect.stringContaining('differs') });
    expect(orders.find((o) => o.instId === 'P0')).toMatchObject({ kind: 'skip', note: expect.stringContaining('missing') });
    expect(orders.filter((o) => o.kind === 'open')).toHaveLength(4);
  });

  it('skips legs larger than the maximum market order', () => {
    const capped = new Map(universe.map((p) => [p.instId, { ctVal: 1, lotSz: 1, minSz: 1, maxMktSz: 5 }]));
    const orders = planOrders({ ...input, specs: capped, managed: none, positions: [] });
    expect(orders.every((o) => o.kind === 'skip' && o.note!.includes('max market order'))).toBe(true);
  });
});
