import type { Candle } from '../okx/okx-types';
import { aggregate4h } from './aggregate-candles';
import { buildPairContext, type PairContext } from './pair-series';

export { aggregate4h };

// Deterministic candle generators for tests. Not used by production code.

export const HOUR = 3_600_000;

/** Park-Miller generator: integer math stays below 2^53, so the Python reference produces identical numbers. */
export function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

export function candle(ts: number, open: number, high: number, low: number, close: number, volQuote = 1000): Candle {
  return { ts, open, high, low, close, volContracts: volQuote, volBase: volQuote, volQuote, confirmed: true };
}

/** Same series as the Python reference script that produced the expected indicator values. */
export function referenceCandles(n = 80): Candle[] {
  const r = rng(12345);
  const out: Candle[] = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    const open = price;
    const close = open + 0.15 + (r() - 0.5) * 4;
    const high = Math.max(open, close) + r() * 1.5;
    const low = Math.min(open, close) - r() * 1.5;
    out.push(candle(i * HOUR, open, high, low, close));
    price = close;
  }
  return out;
}

export interface Segment {
  bars: number;
  /** Mean fractional change per bar. */
  drift: number;
  /** Multiplier on the base volume. */
  vol?: number;
  /** Random body noise as a fraction of price. */
  noise?: number;
}

/** Piecewise price path: each segment drifts with small deterministic noise. */
export function buildPath(startTs: number, startPrice: number, segments: Segment[], seed = 7, stepMs = HOUR): Candle[] {
  const r = rng(seed);
  const out: Candle[] = [];
  let price = startPrice;
  let ts = startTs;
  for (const seg of segments) {
    for (let i = 0; i < seg.bars; i++) {
      const open = price;
      const close = open * (1 + seg.drift + (r() - 0.5) * (seg.noise ?? 0.002));
      const high = Math.max(open, close) * (1 + r() * 0.002);
      const low = Math.min(open, close) * (1 - r() * 0.002);
      out.push(candle(ts, open, high, low, close, 1000 * (seg.vol ?? 1) * (0.9 + 0.2 * r())));
      price = close;
      ts += stepMs;
    }
  }
  return out;
}

/** Pair context with 4H built from 1H; drops trailing 1H bars so 4H groups stay complete. */
export function pairContextFrom(c1h: Candle[]): PairContext {
  const whole = c1h.slice(0, c1h.length - (c1h.length % 4));
  return buildPairContext(whole, aggregate4h(whole));
}

// Frozen scenarios found by a parameter search; a detector regression shows up as a test failure.
export const longPullbackFixture = () =>
  buildPath(0, 1000, [{ bars: 393, drift: 0.002, noise: 0.003 }, { bars: 5, drift: -0.006 }, { bars: 2, drift: 0.006 }]);
export const shortPullbackFixture = () =>
  buildPath(0, 1000, [{ bars: 393, drift: -0.002, noise: 0.003 }, { bars: 5, drift: 0.006 }, { bars: 2, drift: -0.006 }]);
export const breakoutFixture = (vol: number) =>
  buildPath(0, 1000, [{ bars: 369, drift: 0.002, noise: 0.003 }, { bars: 30, drift: 0.0001, noise: 0.001 }, { bars: 1, drift: 0.02, vol, noise: 0.0001 }]);
