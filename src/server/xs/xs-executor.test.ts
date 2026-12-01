import { describe, expect, it } from 'vitest';
import type { XsPair } from '../backtest/xs-momentum';
import { openDatabase } from '../db/database';
import { XsStore } from '../db/xs-store';
import { OkxAmbiguousError } from '../okx/okx-rest-client';
import type { PlaceOrderParams } from '../okx/okx-trade-api';
import type { Instrument, OrderAck, Position, Raw } from '../okx/okx-types';
import { candle } from '../strategy/candle-fixtures';
import { WEEK_MS, XsExecutor, type XsExchange } from './xs-executor';

const H = 3_600_000;
const BOUNDARY = 5 * WEEK_MS; // epoch-aligned weekly boundary
const NOW = BOUNDARY + 2 * 60_000;

function pair(instId: string, drift: number): XsPair {
  const candles = [];
  let price = 100;
  for (let i = 0; i < 49 * 24; i++) {
    const next = price * (1 + drift);
    candles.push(candle(i * H, price, Math.max(price, next), Math.min(price, next), next, 60_000_000 / 24));
    price = next;
  }
  return { instId, candles };
}
const universe = Array.from({ length: 12 }, (_, i) => pair(`P${i}`, (i - 5.5) * 0.00005));
const instrument = (instId: string): Instrument => ({ instId, ctVal: 1, ctValCcy: 'X', ctType: 'linear', instCategory: '1', lotSz: 1, minSz: 1, maxMktSz: null, tickSz: 0.01, settleCcy: 'USDT', state: 'live', listTime: 0, maxLever: 20 });

/** In-memory exchange: market orders fill at once at the reference price. */
class FakeExchange implements XsExchange {
  env: 'demo' | 'live' = 'demo';
  pos = new Map<string, number>();
  orders = new Map<string, Raw>();
  placed: PlaceOrderParams[] = [];
  cancelled: string[] = [];
  /** Reference prices at the boundary under test; the real market and the venue agree unless a test says otherwise. */
  prices = new Map(universe.map((p) => [p.instId, p.candles.find((c) => c.ts === BOUNDARY - H)!.close]));
  /** Instrument whose market orders rest unfilled. */
  stuckOn: string | null = null;
  /** Instrument whose reduce-only (close) orders are rejected. */
  failCloseOn: string | null = null;
  /** Instrument whose market order fills only half and then rests. */
  halfOn: string | null = null;
  ambiguousOn: string | null = null;
  failOn: string | null = null;
  /** 1-based call number from which positions() throws (0 = never). */
  positionsFailFrom = 0;
  positionsCalls = 0;

  instruments = async () => universe.map((p) => instrument(p.instId));
  equity = async () => 10_000;
  lastPrices = async () => this.prices;
  cancel = async (ref: { clOrdId?: string }) => {
    this.cancelled.push(ref.clOrdId ?? '');
    const o = this.orders.get(ref.clOrdId ?? '');
    if (o) o.state = 'canceled';
  };
  positions = async (): Promise<Position[]> => {
    if (this.positionsFailFrom && ++this.positionsCalls >= this.positionsFailFrom) throw new Error('positions unavailable');
    return [...this.pos].map(([instId, pos]) => ({ instId, pos, markPx: 100, avgPx: 100, fundingFee: 0 }) as Position);
  };
  order = async (ref: { clOrdId?: string }) => this.orders.get(ref.clOrdId ?? '') ?? null;
  place = async (p: PlaceOrderParams): Promise<OrderAck> => {
    if (p.instId === this.failOn || (p.reduceOnly && p.instId === this.failCloseOn)) throw new Error('insufficient margin');
    this.placed.push(p);
    const sz = Number(p.sz);
    const done = p.instId === this.stuckOn ? 0 : p.instId === this.halfOn ? sz / 2 : sz;
    this.pos.set(p.instId, (this.pos.get(p.instId) ?? 0) + (p.side === 'buy' ? done : -done));
    this.orders.set(p.clOrdId, done === sz ? { state: 'filled', accFillSz: p.sz, avgPx: '100.05', fee: '-0.5' } : { state: 'live', accFillSz: String(done), avgPx: '100.05', fee: '-0.25' });
    if (p.instId === this.ambiguousOn) throw new OkxAmbiguousError('/api/v5/trade/order', new Error('timeout'));
    return { clOrdId: p.clOrdId, ordId: '1', sCode: '0', sMsg: '' };
  };
}

function setup(over: { now?: number; forwardStart?: number } = {}) {
  const store = new XsStore(openDatabase(':memory:'));
  const exchange = new FakeExchange();
  const make = () =>
    new XsExecutor({
      exchange: () => exchange,
      store,
      refreshHistory: async () => {},
      loadPairs: () => universe,
      now: () => over.now ?? NOW,
      forwardStart: over.forwardStart ?? BOUNDARY,
      sleep: async () => {},
    });
  return { store, exchange, executor: make(), make };
}

describe('XsExecutor', () => {
  it('opens the book once, records fills and reconciles', async () => {
    const { store, exchange, executor } = setup();
    await executor.tick();
    const row = store.rebalance('demo', BOUNDARY)!;
    expect(row.status).toBe('executed');
    expect(row.book!.longs.sort()).toEqual(['P10', 'P11', 'P9']);
    expect(exchange.placed).toHaveLength(6);
    expect(exchange.placed.every((p) => p.tdMode === 'cross' && p.ordType === 'market')).toBe(true);
    const fills = store.fills(row.id);
    expect(fills.every((f) => f.status === 'filled' && f.fillPx === 100.05 && f.fee === -0.5)).toBe(true);

    await executor.tick(); // same week again
    expect(exchange.placed).toHaveLength(6);
  });

  it('closes dropped legs with reduce-only market orders in the next week', async () => {
    const { store, exchange, executor } = setup({ now: NOW });
    await executor.tick();
    // Next week: the strongest names fell, so yesterday's longs must be closed and flipped.
    const flipped = universe.map((p, i) => ({ ...p, candles: p.candles.map((c) => ({ ...c, close: c.ts >= BOUNDARY ? c.close * (i >= 6 ? 0.5 : 1.5) : c.close })) }));
    const next = new XsExecutor({ exchange: () => exchange, store, refreshHistory: async () => {}, loadPairs: () => flipped, now: () => NOW + WEEK_MS, forwardStart: BOUNDARY, sleep: async () => {} });
    exchange.placed.length = 0;
    exchange.prices = new Map(flipped.map((p) => [p.instId, p.candles.find((c) => c.ts === BOUNDARY + WEEK_MS - H)!.close]));
    await next.tick();
    const closes = exchange.placed.filter((p) => p.reduceOnly);
    expect(closes.length).toBeGreaterThan(0);
    expect(store.rebalance('demo', BOUNDARY + WEEK_MS)!.status).toBe('executed');
    expect(store.legs(store.rebalance('demo', BOUNDARY + WEEK_MS)!.id).length).toBe(6);
  });

  it('does not duplicate orders when a POST outcome is unknown', async () => {
    const { store, exchange, executor } = setup();
    exchange.ambiguousOn = 'P11';
    await executor.tick();
    expect(exchange.placed.filter((p) => p.instId === 'P11')).toHaveLength(1);
    expect(store.rebalance('demo', BOUNDARY)!.status).toBe('executed');
  });

  it('resumes after a crash before reconciliation without sending anything twice', async () => {
    const { store, exchange, executor, make } = setup();
    exchange.positionsFailFrom = 2; // plan reads positions once; reconcile is the second read
    await expect(executor.tick()).rejects.toThrow('positions unavailable');
    expect(store.rebalance('demo', BOUNDARY)!.status).toBe('planned');
    const sent = exchange.placed.length;
    exchange.positionsFailFrom = 0;
    await make().tick();
    expect(exchange.placed).toHaveLength(sent);
    expect(store.rebalance('demo', BOUNDARY)!.status).toBe('executed');
  });

  it('marks the rebalance failed when an order is rejected', async () => {
    const { store, exchange, executor } = setup();
    exchange.failOn = 'P9';
    await executor.tick();
    const row = store.rebalance('demo', BOUNDARY)!;
    expect(row.status).toBe('failed');
    expect(row.note).toContain('P9');
    await executor.tick();
    expect(exchange.placed).toHaveLength(5); // a failed week is not retried automatically
  });

  it('cancels a market order that is still resting when the window closes', async () => {
    const { store, exchange, executor } = setup();
    exchange.stuckOn = 'P11';
    await executor.tick();
    expect(store.rebalance('demo', BOUNDARY)!.status).toBe('planned'); // waits: the order may still fill
    const late = new XsExecutor({ exchange: () => exchange, store, refreshHistory: async () => {}, loadPairs: () => universe, now: () => BOUNDARY + 7 * H, forwardStart: BOUNDARY, sleep: async () => {} });
    exchange.stuckOn = null;
    await late.tick();
    expect(exchange.cancelled).toHaveLength(1);
    expect(store.rebalance('demo', BOUNDARY)!.status).toBe('failed');
  });

  it('settles an unresolved week before planning the next one, so its positions are closed', async () => {
    const { store, exchange, executor } = setup();
    exchange.stuckOn = 'P11';
    await executor.tick();
    expect(store.rebalance('demo', BOUNDARY)!.status).toBe('planned');
    exchange.stuckOn = null;
    const nextWeek = new XsExecutor({ exchange: () => exchange, store, refreshHistory: async () => {}, loadPairs: () => universe.map((p) => ({ ...p, candles: p.candles.map((c) => ({ ...c, volQuote: 1 })) })), now: () => NOW + WEEK_MS, forwardStart: BOUNDARY, sleep: async () => {} });
    await nextWeek.tick();
    expect(store.rebalance('demo', BOUNDARY)!.status).toBe('failed');
    expect(exchange.cancelled).toHaveLength(1);
    // Nothing is liquid enough next week, so the five legs that did open must be closed, not forgotten.
    const week2 = store.rebalance('demo', BOUNDARY + WEEK_MS)!;
    expect(store.fills(week2.id).filter((f) => f.kind === 'close')).toHaveLength(5);
    expect([...exchange.pos.values()].every((p) => p === 0)).toBe(true);
  });

  it('does not trade a flat book caused by stale candle data', async () => {
    const { store, exchange } = setup();
    const stale = universe.map((p) => ({ ...p, candles: p.candles.filter((c) => c.ts < BOUNDARY - 3 * H) }));
    let refreshed = 0;
    const executor = new XsExecutor({ exchange: () => exchange, store, refreshHistory: async () => void refreshed++, loadPairs: () => stale, now: () => NOW, forwardStart: BOUNDARY, sleep: async () => {} });
    await expect(executor.tick()).rejects.toThrow('stale');
    expect(refreshed).toBe(1);
    expect(store.rebalance('demo', BOUNDARY)).toBeNull();
    expect(exchange.placed).toHaveLength(0);
  });

  it('keeps a half-filled order that is cancelled at expiry instead of dropping the fill', async () => {
    const { store, exchange, executor } = setup();
    exchange.halfOn = 'P11';
    await executor.tick();
    const late = new XsExecutor({ exchange: () => exchange, store, refreshHistory: async () => {}, loadPairs: () => universe, now: () => BOUNDARY + 7 * H, forwardStart: BOUNDARY, sleep: async () => {} });
    await late.tick();
    const row = store.rebalance('demo', BOUNDARY)!;
    const f = store.fills(row.id).find((x) => x.instId === 'P11')!;
    expect(f).toMatchObject({ status: 'filled', fillSz: exchange.pos.get('P11') });
    expect(f.note).toContain('partial');
    expect(row.status).toBe('executed'); // positions agree with the recorded fills
  });

  it('closes a position whose close failed in an earlier week, and opens a flipped leg only after its close filled', async () => {
    const { store, exchange, executor } = setup();
    await executor.tick(); // week 1 opens P9..P11 long, P0..P2 short
    exchange.failCloseOn = 'P11';
    const lowVol = universe.map((p) => ({ ...p, candles: p.candles.map((c) => ({ ...c, volQuote: 1 })) }));
    const week2 = new XsExecutor({ exchange: () => exchange, store, refreshHistory: async () => {}, loadPairs: () => lowVol, now: () => NOW + WEEK_MS, forwardStart: BOUNDARY, sleep: async () => {} });
    await week2.tick(); // flat book: everything is closed except P11, whose close is rejected
    expect(store.rebalance('demo', BOUNDARY + WEEK_MS)!.status).toBe('failed');
    expect(exchange.pos.get('P11')).toBeGreaterThan(0);

    exchange.failCloseOn = null;
    const week3 = new XsExecutor({ exchange: () => exchange, store, refreshHistory: async () => {}, loadPairs: () => lowVol, now: () => NOW + 2 * WEEK_MS, forwardStart: BOUNDARY, sleep: async () => {} });
    await week3.tick(); // P11 is no longer in any book but is still managed, so it is closed now
    expect(exchange.pos.get('P11')).toBe(0);
  });

  it('never adopts a leftover position on a target instrument', async () => {
    const { exchange, executor, store } = setup();
    exchange.pos.set('P11', 40); // e.g. left over from a rehearsal
    await executor.tick();
    expect(exchange.placed.find((p) => p.instId === 'P11')).toBeUndefined();
    expect(store.fills(store.rebalance('demo', BOUNDARY)!.id).find((f) => f.instId === 'P11')).toMatchObject({ status: 'skipped' });
  });

  it('refuses to run on the live account', async () => {
    const { exchange, executor } = setup();
    exchange.env = 'live';
    await expect(executor.tick()).rejects.toThrow('demo');
    expect(exchange.placed).toHaveLength(0);
  });

  it('records a missed week instead of trading late, and ignores weeks before the forward start', async () => {
    const late = setup({ now: BOUNDARY + 7 * H });
    await late.executor.tick();
    expect(late.store.rebalance('demo', BOUNDARY)).toMatchObject({ status: 'missed' });
    expect(late.exchange.placed).toHaveLength(0);

    const early = setup({ forwardStart: BOUNDARY + WEEK_MS });
    await early.executor.tick();
    expect(early.store.rebalance('demo', BOUNDARY)).toBeNull();
  });
});
