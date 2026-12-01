import type { Candle } from '../okx/okx-types';

const H1_MS = 3_600_000;
const H4_MS = 4 * H1_MS;

/**
 * Complete, UTC-aligned candles of `targetMs` built from contiguous candles of `barMs` (e.g. 1H -> 4H, 4H -> 1D).
 * Incomplete or non-contiguous groups are dropped, so every output candle covers exactly one full period.
 */
export function aggregateCandles(candles: Candle[], barMs: number, targetMs: number): Candle[] {
  const per = targetMs / barMs;
  const groups = new Map<number, Candle[]>();
  for (const c of candles) {
    const key = Math.floor(c.ts / targetMs) * targetMs;
    const group = groups.get(key);
    if (group) group.push(c);
    else groups.set(key, [c]);
  }
  return [...groups.entries()]
    .filter(([ts, g]) => g.length === per && g.every((c, i) => c.ts === ts + i * barMs))
    .map(([ts, g]) => ({
      ts,
      open: g[0]!.open,
      high: Math.max(...g.map((c) => c.high)),
      low: Math.min(...g.map((c) => c.low)),
      close: g[per - 1]!.close,
      volContracts: g.reduce((a, c) => a + c.volContracts, 0),
      volBase: g.reduce((a, c) => a + c.volBase, 0),
      volQuote: g.reduce((a, c) => a + c.volQuote, 0),
      confirmed: true,
    }));
}

export const aggregate4h = (c1h: Candle[]): Candle[] => aggregateCandles(c1h, H1_MS, H4_MS);
