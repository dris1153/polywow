import { describe, expect, it } from 'vitest';
import { HOUR, breakoutFixture, buildPath, longPullbackFixture, pairContextFrom, shortPullbackFixture } from './candle-fixtures';
import { detectBreakout, detectSetup, detectTrendPullback } from './setup-detectors';
import { aggregateCandles } from './aggregate-candles';
import { buildPairContext } from './pair-series';
import { strategyConfig as cfg } from './strategy-config';

const ID = 'X-USDT-SWAP';

const context = pairContextFrom;
const longPullback = longPullbackFixture;
const shortPullback = shortPullbackFixture;
const breakout = breakoutFixture;

describe('trend pullback', () => {
  it('fires a long after a pullback to EMA20 in a 4H uptrend', () => {
    const ctx = context(longPullback());
    const i = ctx.h1.candles.length - 1;
    const setup = detectTrendPullback(ctx, i, ID, 'long', cfg.pullback)!;
    expect(setup).not.toBeNull();
    expect(setup).toMatchObject({ direction: 'long', setup: 'trend_pullback', rr: 2, entry: ctx.h1.close[i], candleTs: ctx.h1.candles[i]!.ts });
    expect(setup.stopLoss).toBeLessThan(setup.entry);
    expect(setup.takeProfit - setup.entry).toBeCloseTo(2 * (setup.entry - setup.stopLoss), 8);
    expect(detectTrendPullback(ctx, i, ID, 'short', cfg.pullback)).toBeNull();
  });

  it('fires a short in a 4H downtrend (mirror)', () => {
    const ctx = context(shortPullback());
    const i = ctx.h1.candles.length - 1;
    const setup = detectTrendPullback(ctx, i, ID, 'short', cfg.pullback)!;
    expect(setup).not.toBeNull();
    expect(setup.stopLoss).toBeGreaterThan(setup.entry);
    expect(setup.takeProfit).toBeLessThan(setup.entry);
    expect(detectTrendPullback(ctx, i, ID, 'long', cfg.pullback)).toBeNull();
  });

  it('does not fire in a plain uptrend without a pullback', () => {
    const ctx = context(buildPath(0, 1000, [{ bars: 400, drift: 0.002, noise: 0.003 }]));
    expect(detectSetup(ctx, ctx.h1.candles.length - 1, ID, cfg)).toBeNull();
  });

  it('gives the same answer with or without later candles (no lookahead)', () => {
    const base = longPullback();
    const last = base.length - 1;
    const later = buildPath(base.length * HOUR, base.at(-1)!.close, [{ bars: 24, drift: -0.003 }], 99);
    const truncated = context(base);
    const extended = context([...base, ...later]);
    expect(detectTrendPullback(extended, last, ID, 'long', cfg.pullback)).toEqual(detectTrendPullback(truncated, last, ID, 'long', cfg.pullback));
    expect(extended.h4IndexFor1h[last]).toBe(truncated.h4IndexFor1h[last]);
  });
});

describe('breakout', () => {
  it('fires on a high-volume close above the 20-bar high in a trending 4H', () => {
    const ctx = context(breakout(2));
    const i = ctx.h1.candles.length - 1;
    const setup = detectBreakout(ctx, i, ID, 'long', cfg.breakout)!;
    expect(setup).toMatchObject({ direction: 'long', setup: 'breakout', rr: 2.5 });
    expect(setup.entry - setup.stopLoss).toBeCloseTo(1.5 * ctx.h1.atr14[i]!, 8);
  });

  it('needs volume confirmation', () => {
    const ctx = context(breakout(1));
    expect(detectBreakout(ctx, ctx.h1.candles.length - 1, ID, 'long', cfg.breakout)).toBeNull();
  });

  it('needs a trending 4H (ADX gate)', () => {
    const ctx = context(breakout(2));
    const i = ctx.h1.candles.length - 1;
    expect(detectBreakout(ctx, i, ID, 'long', { ...cfg.breakout, minAdx4h: 101 })).toBeNull();
  });
});

describe('1H -> 4H alignment', () => {
  it('only maps 4H candles that are fully closed by the end of the 1H bar', () => {
    const ctx = context(buildPath(0, 100, [{ bars: 16, drift: 0.001 }]));
    // 1H bar 3 closes at 4h: the first 4H candle (ts 0) is complete exactly then.
    expect(ctx.h4IndexFor1h.slice(0, 8)).toEqual([-1, -1, -1, 0, 0, 0, 0, 1]);
  });
});

describe('4H signals with a daily trend series', () => {
  it('maps each 4H bar to the last daily candle that has fully closed by the end of that bar', () => {
    const H4 = 4 * HOUR;
    const c4h = buildPath(0, 100, [{ bars: 18, drift: 0.001 }], 7, H4); // three days of 4H bars
    const d1 = aggregateCandles(c4h, H4, 24 * HOUR);
    const ctx = buildPairContext(c4h, d1, 20, H4, 24 * HOUR);
    // The 6th 4H bar (index 5) closes exactly at 24h, when day 0 is complete; the first day is unusable before that.
    expect(ctx.h4IndexFor1h.slice(0, 13)).toEqual([-1, -1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 1, 1]);
  });
});

