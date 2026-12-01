import { describe, expect, it } from 'vitest';
import { openDatabase } from '../db/database';
import { HistoryStore } from '../db/history-store';
import type { Candle } from '../okx/okx-types';
import { candle } from '../strategy/candle-fixtures';
import { syncInstrumentHistory, type HistoryPort } from './history-sync';

const HOUR = 3_600_000;
const MONTH = 30 * 24 * HOUR;
const NOW = 100 * MONTH;

// Exchange stand-in: hourly candles from `listedAt` to the last closed hour, paged newest-first like history-candles.
class FakeHistory implements HistoryPort {
  calls: (number | undefined)[] = [];
  constructor(private readonly listedAt: number, private readonly pageSize = 300, private now = NOW) {}
  advance(ms: number) {
    this.now += ms;
  }
  async historyCandles(_instId: string, _bar: '1H', before?: number): Promise<Candle[]> {
    this.calls.push(before);
    const newest = Math.floor(this.now / HOUR) * HOUR - HOUR;
    const start = before === undefined ? newest : Math.min(newest, before - HOUR);
    const rows: Candle[] = [];
    for (let ts = start; ts >= this.listedAt && rows.length < this.pageSize; ts -= HOUR) rows.push(candle(ts, 100, 101, 99, 100));
    return rows;
  }
  async fundingRateHistory() {
    return [{ fundingTime: NOW - 8 * HOUR, realizedRate: 0.0001 }, { fundingTime: NOW - 16 * HOUR, realizedRate: null }];
  }
}

const fresh = () => new HistoryStore(openDatabase(':memory:'));

describe('syncInstrumentHistory', () => {
  it('pages back to the requested number of months and stores contiguous candles', async () => {
    const store = fresh();
    const port = new FakeHistory(NOW - 12 * MONTH);
    await syncInstrumentHistory(port, store, 'X', { months: 2, now: NOW });

    const candles = store.candles('X');
    expect(candles[0]!.ts).toBeLessThanOrEqual(NOW - 2 * MONTH);
    expect(candles.at(-1)!.ts).toBe(NOW - HOUR);
    expect(candles.every((c, i) => i === 0 || c.ts - candles[i - 1]!.ts === HOUR)).toBe(true);
    expect(port.calls.length).toBeGreaterThanOrEqual(5);
  });

  it('stops at the start of the instrument history', async () => {
    const store = fresh();
    await syncInstrumentHistory(new FakeHistory(NOW - 10 * 24 * HOUR), store, 'NEW', { months: 24, now: NOW });
    expect(store.range('NEW')!.min).toBe(NOW - 10 * 24 * HOUR);
  });

  it('is resumable: a second run fetches only the new bars and does not duplicate', async () => {
    const store = fresh();
    const port = new FakeHistory(NOW - 12 * MONTH);
    await syncInstrumentHistory(port, store, 'X', { months: 1, now: NOW });
    const first = store.candles('X').length;

    port.calls = [];
    port.advance(5 * HOUR);
    await syncInstrumentHistory(port, store, 'X', { months: 1, now: NOW + 5 * HOUR });
    expect(store.candles('X').length).toBe(first + 5);
    expect(port.calls.length).toBe(1); // one page for the gap, none for older history
  });

  it('extends older history when more months are requested', async () => {
    const store = fresh();
    const port = new FakeHistory(NOW - 12 * MONTH);
    await syncInstrumentHistory(port, store, 'X', { months: 1, now: NOW });
    await syncInstrumentHistory(port, store, 'X', { months: 3, now: NOW });
    expect(store.range('X')!.min).toBeLessThanOrEqual(NOW - 3 * MONTH);
    const candles = store.candles('X');
    expect(candles.every((c, i) => i === 0 || c.ts - candles[i - 1]!.ts === HOUR)).toBe(true);
  });

  it('keeps only realized funding rates', async () => {
    const store = fresh();
    await syncInstrumentHistory(new FakeHistory(NOW - MONTH), store, 'X', { months: 1, now: NOW });
    expect([...store.funding('X').entries()]).toEqual([[NOW - 8 * HOUR, 0.0001]]);
  });
});

describe('HistoryStore', () => {
  it('ignores unconfirmed candles, replaces duplicates and filters by range', () => {
    const store = fresh();
    store.saveCandles('X', [candle(1 * HOUR, 1, 2, 0.5, 1.5), { ...candle(2 * HOUR, 1, 1, 1, 1), confirmed: false }, candle(3 * HOUR, 1, 1, 1, 1)]);
    store.saveCandles('X', [candle(1 * HOUR, 9, 9, 9, 9)]);
    expect(store.candles('X').map((c) => [c.ts / HOUR, c.open])).toEqual([[1, 9], [3, 1]]);
    expect(store.candles('X', 2 * HOUR, 3 * HOUR)).toHaveLength(1);
    expect(store.instruments()).toEqual(['X']);
    expect(store.range('none')).toBeNull();
  });
});
