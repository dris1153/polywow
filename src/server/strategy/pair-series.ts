import type { Candle } from '../okx/okx-types';
import { adx, atr, donchianHigh, donchianLow, ema, rsi, sma } from './indicators';

const H1_MS = 3_600_000;
const H4_MS = 4 * H1_MS;

/** Candles (ascending, confirmed only) with every indicator the strategy reads, computed once. */
export interface Series {
  candles: Candle[];
  close: number[];
  high: number[];
  low: number[];
  ema20: number[];
  ema50: number[];
  ema200: number[];
  rsi14: number[];
  atr14: number[];
  adx14: number[];
  /** SMA of quote volume including the current bar. */
  volSma20: number[];
  donHigh20: number[];
  donLow20: number[];
}

export function buildSeries(candles: Candle[], donchianBars = 20): Series {
  const close = candles.map((c) => c.close);
  const high = candles.map((c) => c.high);
  const low = candles.map((c) => c.low);
  return {
    candles,
    close,
    high,
    low,
    ema20: ema(close, 20),
    ema50: ema(close, 50),
    ema200: ema(close, 200),
    rsi14: rsi(close, 14),
    atr14: atr(candles, 14),
    adx14: adx(candles, 14),
    volSma20: sma(candles.map((c) => c.volQuote), 20),
    donHigh20: donchianHigh(high, donchianBars),
    donLow20: donchianLow(low, donchianBars),
  };
}

/** 1H signal series plus the 4H trend series, with a precomputed 1H -> 4H index map (no lookahead). */
export interface PairContext {
  h1: Series;
  h4: Series;
  /** For each 1H index, the last 4H candle that is fully closed by the end of that 1H bar (-1 if none). */
  h4IndexFor1h: number[];
}

/**
 * `h1` is the signal series and `h4` the trend series; the names are historical. Bar sizes default to 1H signals + 4H trend,
 * and the backtester also uses 4H signals + 1D trend.
 */
export function buildPairContext(c1h: Candle[], c4h: Candle[], donchianBars = 20, signalMs = H1_MS, trendMs = H4_MS): PairContext {
  const h4IndexFor1h: number[] = [];
  let j = -1;
  for (const bar of c1h) {
    const closeOfBar = bar.ts + signalMs;
    while (j + 1 < c4h.length && c4h[j + 1]!.ts + trendMs <= closeOfBar) j++;
    h4IndexFor1h.push(j);
  }
  return { h1: buildSeries(c1h, donchianBars), h4: buildSeries(c4h, donchianBars), h4IndexFor1h };
}
