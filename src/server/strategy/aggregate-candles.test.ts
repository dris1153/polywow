import { describe, expect, it } from 'vitest';
import { aggregate4h, aggregateCandles } from './aggregate-candles';
import { buildPath, HOUR } from './candle-fixtures';

const H4 = 4 * HOUR;
const D1 = 24 * HOUR;

describe('aggregateCandles', () => {
  it('builds 4H candles from 1H with correct OHLCV', () => {
    const c1h = buildPath(0, 100, [{ bars: 8, drift: 0.01 }]);
    const c4h = aggregate4h(c1h);
    expect(c4h).toHaveLength(2);
    expect(c4h[0]).toMatchObject({ ts: 0, open: c1h[0]!.open, close: c1h[3]!.close, high: Math.max(...c1h.slice(0, 4).map((c) => c.high)), low: Math.min(...c1h.slice(0, 4).map((c) => c.low)) });
    expect(c4h[1]!.volQuote).toBeCloseTo(c1h.slice(4, 8).reduce((a, c) => a + c.volQuote, 0), 8);
  });

  it('builds daily candles from 4H and drops incomplete or broken groups', () => {
    const c4h = buildPath(0, 100, [{ bars: 12, drift: 0.01 }], 7, H4); // two full days
    expect(aggregateCandles(c4h, H4, D1)).toHaveLength(2);
    expect(aggregateCandles(c4h.slice(2), H4, D1).map((c) => c.ts)).toEqual([D1]); // first day starts mid-way: dropped
    expect(aggregateCandles([...c4h.slice(0, 2), ...c4h.slice(3)], H4, D1).map((c) => c.ts)).toEqual([D1]); // hole inside day 1: dropped
  });
});
