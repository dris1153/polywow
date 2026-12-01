import { describe, expect, it } from 'vitest';
import { referenceCandles } from './candle-fixtures';
import { adx, atr, donchianHigh, donchianLow, ema, rsi, sma } from './indicators';

// Expected values come from an independent textbook Wilder implementation (see the scratch Python script used to generate them).
const candles = referenceCandles(80);
const close = candles.map((c) => c.close);

describe('indicators vs reference', () => {
  it('EMA(20) matches', () => {
    const e = ema(close, 20);
    expect(e[18]).toBeNaN();
    expect(e[27]).toBeCloseTo(102.07832624, 6);
    expect(e[79]).toBeCloseTo(114.23853923, 6);
  });

  it('RSI(14) matches', () => {
    const r = rsi(close, 14);
    expect(r[13]).toBeNaN();
    expect(r[27]).toBeCloseTo(69.66872245, 6);
    expect(r[28]).toBeCloseTo(70.13655976, 6);
    expect(r[79]).toBeCloseTo(62.60464009, 6);
  });

  it('ATR(14) matches', () => {
    const a = atr(candles, 14);
    expect(a[13]).toBeNaN();
    expect(a[27]).toBeCloseTo(2.29230038, 6);
    expect(a[79]).toBeCloseTo(2.44519815, 6);
  });

  it('ADX(14) matches and starts at index 27', () => {
    const a = adx(candles, 14);
    expect(a[26]).toBeNaN();
    expect(a[27]).toBeCloseTo(31.11994702, 6);
    expect(a[28]).toBeCloseTo(32.41686315, 6);
    expect(a[79]).toBeCloseTo(28.24112889, 6);
  });
});

describe('simple indicators', () => {
  it('SMA uses a rolling window', () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([NaN, NaN, 2, 3, 4]);
  });

  it('Donchian excludes the current bar', () => {
    const highs = [1, 5, 3, 2, 9];
    const lows = [0, 4, 2, 1, 8];
    expect(donchianHigh(highs, 3)).toEqual([NaN, NaN, NaN, 5, 5]);
    expect(donchianLow(lows, 3)).toEqual([NaN, NaN, NaN, 0, 1]);
  });

  it('series shorter than the period stay NaN', () => {
    expect(ema([1, 2], 5).every(Number.isNaN)).toBe(true);
    expect(rsi([1, 2, 3], 14).every(Number.isNaN)).toBe(true);
  });
});
