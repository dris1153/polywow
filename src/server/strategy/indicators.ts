import type { Candle } from '../okx/okx-types';

// All functions are pure and return an array aligned with the input; warm-up entries are NaN.

const nanArray = (n: number) => new Array<number>(n).fill(NaN);

export function sma(values: number[], period: number): number[] {
  const out = nanArray(values.length);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/** Seeded with the SMA of the first `period` values (same convention as TA-Lib). */
export function ema(values: number[], period: number): number[] {
  const out = nanArray(values.length);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's RSI. */
export function rsi(close: number[], period = 14): number[] {
  const out = nanArray(close.length);
  if (close.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = close[i]! - close[i - 1]!;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  const value = () => (avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss));
  out[period] = value();
  for (let i = period + 1; i < close.length; i++) {
    const d = close[i]! - close[i - 1]!;
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = value();
  }
  return out;
}

function trueRange(c: Candle[], i: number): number {
  const prevClose = c[i - 1]!.close;
  return Math.max(c[i]!.high - c[i]!.low, Math.abs(c[i]!.high - prevClose), Math.abs(c[i]!.low - prevClose));
}

/** Wilder's ATR; the first value sits at index `period` (true range needs a previous close). */
export function atr(c: Candle[], period = 14): number[] {
  const out = nanArray(c.length);
  if (c.length <= period) return out;
  let prev = 0;
  for (let i = 1; i <= period; i++) prev += trueRange(c, i);
  prev /= period;
  out[period] = prev;
  for (let i = period + 1; i < c.length; i++) {
    prev = (prev * (period - 1) + trueRange(c, i)) / period;
    out[i] = prev;
  }
  return out;
}

/** Wilder's ADX; the first value sits at index 2*period - 1. */
export function adx(c: Candle[], period = 14): number[] {
  const out = nanArray(c.length);
  if (c.length < 2 * period) return out;

  let tr = 0;
  let plus = 0;
  let minus = 0;
  const dx = nanArray(c.length);
  for (let i = 1; i < c.length; i++) {
    const up = c[i]!.high - c[i - 1]!.high;
    const down = c[i - 1]!.low - c[i]!.low;
    const plusDm = up > down && up > 0 ? up : 0;
    const minusDm = down > up && down > 0 ? down : 0;
    if (i <= period) {
      tr += trueRange(c, i);
      plus += plusDm;
      minus += minusDm;
    } else {
      tr = tr - tr / period + trueRange(c, i);
      plus = plus - plus / period + plusDm;
      minus = minus - minus / period + minusDm;
    }
    if (i >= period) {
      const plusDi = tr === 0 ? 0 : (100 * plus) / tr;
      const minusDi = tr === 0 ? 0 : (100 * minus) / tr;
      const sum = plusDi + minusDi;
      dx[i] = sum === 0 ? 0 : (100 * Math.abs(plusDi - minusDi)) / sum;
    }
  }

  let prev = 0;
  for (let i = period; i < 2 * period; i++) prev += dx[i]!;
  prev /= period;
  out[2 * period - 1] = prev;
  for (let i = 2 * period; i < c.length; i++) {
    prev = (prev * (period - 1) + dx[i]!) / period;
    out[i] = prev;
  }
  return out;
}

/** Highest high of the `period` bars BEFORE each index (the current bar is excluded so a breakout can exceed it). */
export function donchianHigh(highs: number[], period: number): number[] {
  return rollingExtreme(highs, period, Math.max);
}

export function donchianLow(lows: number[], period: number): number[] {
  return rollingExtreme(lows, period, Math.min);
}

function rollingExtreme(values: number[], period: number, pick: (...n: number[]) => number): number[] {
  const out = nanArray(values.length);
  for (let i = period; i < values.length; i++) out[i] = pick(...values.slice(i - period, i));
  return out;
}

export function highestIn(values: number[], from: number, to: number): number {
  return Math.max(...values.slice(from, to + 1));
}

export function lowestIn(values: number[], from: number, to: number): number {
  return Math.min(...values.slice(from, to + 1));
}
