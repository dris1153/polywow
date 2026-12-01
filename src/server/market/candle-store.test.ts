import { describe, expect, it } from 'vitest';
import type { Bar, Candle } from '../okx/okx-types';
import { candle, HOUR } from '../strategy/candle-fixtures';
import { CandleStore, contiguousTail, lastClosedOpenTs, type CandlePort } from './candle-store';

// Exchange stand-in: serves the newest `limit` candles (newest first) of a growing series, current candle unconfirmed.
class FakeExchange implements CandlePort {
  calls: number[] = [];
  constructor(public closedBars: number) {}
  async candles(_instId: string, _bar: Bar, limit = 100): Promise<Candle[]> {
    this.calls.push(limit);
    const rows: Candle[] = [];
    for (let i = this.closedBars; i >= Math.max(0, this.closedBars - limit + 1); i--) {
      rows.push({ ...candle(i * HOUR, 100 + i, 101 + i, 99 + i, 100.5 + i), confirmed: i < this.closedBars });
    }
    return rows;
  }
}

describe('CandleStore', () => {
  it('seeds with 300 bars, keeps confirmed candles only and ascending order', async () => {
    const ex = new FakeExchange(500);
    const store = new CandleStore();
    const candles = await store.refresh(ex, 'X', '1H');
    expect(ex.calls).toEqual([301]);
    expect(candles).toHaveLength(300);
    expect(candles.every((c) => c.confirmed)).toBe(true);
    expect(candles.map((c) => c.ts)).toEqual([...candles.map((c) => c.ts)].sort((a, b) => a - b));
    expect(candles.at(-1)!.ts).toBe(499 * HOUR);
  });

  it('then fetches only a few bars and merges new ones', async () => {
    const ex = new FakeExchange(500);
    const store = new CandleStore();
    await store.refresh(ex, 'X', '1H');
    ex.closedBars = 502;
    const candles = await store.refresh(ex, 'X', '1H');
    expect(ex.calls).toEqual([301, 5]);
    expect(candles).toHaveLength(300); // fixed trailing window
    expect(candles.at(-1)!.ts).toBe(501 * HOUR);
    expect(new Set(candles.map((c) => c.ts)).size).toBe(candles.length);
  });

  it('reseeds when bars were missed beyond the incremental window', async () => {
    const ex = new FakeExchange(500);
    const store = new CandleStore();
    await store.refresh(ex, 'X', '1H');
    ex.closedBars = 520;
    const candles = await store.refresh(ex, 'X', '1H');
    expect(ex.calls).toEqual([301, 5, 301]);
    expect(candles.at(-1)!.ts).toBe(519 * HOUR);
    expect(candles.some((c) => c.ts === 510 * HOUR)).toBe(true);
  });

  it('keeps instruments and bars separate and caps stored history', async () => {
    const ex = new FakeExchange(1000);
    const store = new CandleStore();
    await store.refresh(ex, 'A', '1H');
    await store.refresh(ex, 'B', '4H');
    expect(store.get('A', '1H').length).toBeGreaterThan(0);
    expect(store.get('A', '4H')).toEqual([]);
    expect(store.get('B', '4H').length).toBeLessThanOrEqual(300);
  });

  it('keeps only the contiguous tail when the exchange omitted a candle', async () => {
    const ex = new FakeExchange(500);
    const holey: CandlePort = { candles: async (...a) => (await ex.candles(...a)).filter((c) => c.ts !== 450 * HOUR) };
    const candles = await new CandleStore().refresh(holey, 'X', '1H');
    expect(candles[0]!.ts).toBe(451 * HOUR);
    expect(candles.at(-1)!.ts).toBe(499 * HOUR);
  });

  it('contiguousTail and lastClosedOpenTs behave at boundaries', () => {
    const c = (ts: number) => candle(ts * HOUR, 1, 1, 1, 1);
    expect(contiguousTail([c(1), c(2), c(4), c(5)], HOUR).map((x) => x.ts / HOUR)).toEqual([4, 5]);
    expect(contiguousTail([], HOUR)).toEqual([]);
    expect(lastClosedOpenTs(10 * HOUR + 5, HOUR)).toBe(9 * HOUR);
    expect(lastClosedOpenTs(10 * HOUR, HOUR)).toBe(9 * HOUR);
  });
});
