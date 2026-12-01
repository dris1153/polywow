import type { XsSignal } from './xs-momentum';

const DAY = 86_400_000;
/** Pre-registered (hypothesis 4): funding of the last 7 days ranks the pairs, at least this many settlements must exist in it. */
export const FUNDING_LOOKBACK_DAYS = 7;
export const MIN_SETTLEMENTS = 14;

export interface FundingPoint {
  ts: number;
  /** Fraction of notional paid by longs to shorts at that settlement (negative: shorts pay). */
  rate: number;
}

/** Index of the first point with ts > `after`; the series is ascending. */
function firstAfter(series: FundingPoint[], after: number): number {
  let lo = 0;
  let hi = series.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid]!.ts <= after) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Sum and count of settlements in (after, upTo]. */
function window(series: FundingPoint[], after: number, upTo: number): { sum: number; count: number } {
  let sum = 0;
  let count = 0;
  for (let i = firstAfter(series, after); i < series.length && series[i]!.ts <= upTo; i++) {
    sum += series[i]!.rate;
    count++;
  }
  return { sum, count };
}

/**
 * Funding contrarian: long the pairs whose funding over (t-7d, t] was lowest, short the highest. A long pays the funding of the
 * holding week (t, t+step], a short earns it. A settlement exactly at t belongs to the signal, one exactly at t+step to the holding week.
 */
export function fundingSignal(byInst: Map<string, FundingPoint[]>): XsSignal {
  return {
    score: (p, t) => {
      const series = byInst.get(p.instId);
      if (!series) return undefined;
      const { sum, count } = window(series, t - FUNDING_LOOKBACK_DAYS * DAY, t);
      return count >= MIN_SETTLEMENTS ? -sum : undefined;
    },
    longFunding: (p, t, step) => {
      const series = byInst.get(p.instId);
      return series ? -window(series, t, t + step).sum : undefined;
    },
  };
}
