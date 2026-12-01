import type { Direction, SetupType } from '../../shared/decision-types';
import type { ExitReason } from './fill-simulator';

/** Fraction of equity risked per trade; matches the live risk default. */
export const RISK_PER_TRADE = 0.01;
const DAY_MS = 86_400_000;
const MONTH_MS = 30 * DAY_MS;

export interface Trade {
  instId: string;
  setup: SetupType;
  direction: Direction;
  score: number;
  signalTs: number;
  entryTs: number;
  exitTs: number;
  exitReason: ExitReason;
  grossR: number;
  costR: number;
  netR: number;
  riskFrac: number;
}

export interface Metrics {
  trades: number;
  winRate: number;
  /** Mean net R per trade after all costs. */
  expectancyR: number;
  /** Standard error of the mean net R; expectancy is only meaningful relative to it. */
  expectancySe: number;
  profitFactor: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  sharpe: number;
  tradesPerMonth: number;
}

/** Equity change of one trade: size is capped so notional never exceeds 1x equity (the live per-position cap). */
export const equityFactor = (t: Pick<Trade, 'netR' | 'riskFrac'>, riskPct = RISK_PER_TRADE) => 1 + Math.min(riskPct, t.riskFrac) * t.netR;

export function computeMetrics(trades: Trade[], from: number, to: number): Metrics {
  const sorted = [...trades].sort((a, b) => a.exitTs - b.exitTs);
  let equity = 1;
  let peak = 1;
  let maxDd = 0;
  for (const t of sorted) {
    equity *= equityFactor(t);
    peak = Math.max(peak, equity);
    maxDd = Math.max(maxDd, (peak - equity) / peak);
  }

  const wins = sorted.filter((t) => t.netR > 0);
  const grossWin = wins.reduce((a, t) => a + t.netR, 0);
  const grossLoss = sorted.filter((t) => t.netR <= 0).reduce((a, t) => a - t.netR, 0);
  const months = Math.max((to - from) / MONTH_MS, 1e-9);
  const mean = sorted.length ? sorted.reduce((a, t) => a + t.netR, 0) / sorted.length : 0;
  const variance = sorted.length > 1 ? sorted.reduce((a, t) => a + (t.netR - mean) ** 2, 0) / (sorted.length - 1) : 0;

  return {
    trades: sorted.length,
    winRate: sorted.length ? wins.length / sorted.length : 0,
    expectancyR: mean,
    expectancySe: sorted.length > 1 ? Math.sqrt(variance / sorted.length) : 0,
    profitFactor: grossLoss === 0 ? (grossWin > 0 ? Infinity : 0) : grossWin / grossLoss,
    totalReturnPct: (equity - 1) * 100,
    maxDrawdownPct: maxDd * 100,
    sharpe: dailySharpe(sorted, from, to),
    tradesPerMonth: sorted.length / months,
  };
}

/** Annualised Sharpe of daily equity returns over [from, to]; days without a closed trade count as 0. */
function dailySharpe(sorted: Trade[], from: number, to: number): number {
  const days = Math.floor((to - from) / DAY_MS);
  if (days < 2) return 0;
  const dayReturn = new Array<number>(days).fill(0);
  let equity = 1;
  const dayEndEquity = new Array<number>(days).fill(NaN);
  let idx = 0;
  for (let d = 0; d < days; d++) {
    const dayEnd = from + (d + 1) * DAY_MS;
    while (idx < sorted.length && sorted[idx]!.exitTs <= dayEnd) equity *= equityFactor(sorted[idx++]!);
    dayEndEquity[d] = equity;
  }
  for (let d = 0; d < days; d++) dayReturn[d] = dayEndEquity[d]! / (d === 0 ? 1 : dayEndEquity[d - 1]!) - 1;
  const mean = dayReturn.reduce((a, b) => a + b, 0) / days;
  const variance = dayReturn.reduce((a, b) => a + (b - mean) ** 2, 0) / (days - 1);
  return variance === 0 ? 0 : (mean / Math.sqrt(variance)) * Math.sqrt(365);
}

export interface Breakdown {
  trades: number;
  avgGrossR: number;
  avgCostR: number;
  avgNetR: number;
}

/** Gross vs net per group: makes "no edge before costs" visible without trusting the cost model. */
export function breakdownBy(trades: Trade[], key: (t: Trade) => string): Record<string, Breakdown> {
  const groups = new Map<string, Trade[]>();
  for (const t of trades) groups.set(key(t), [...(groups.get(key(t)) ?? []), t]);
  const avg = (list: Trade[], f: (t: Trade) => number) => list.reduce((a, t) => a + f(t), 0) / list.length;
  return Object.fromEntries([...groups].map(([k, list]) => [k, { trades: list.length, avgGrossR: avg(list, (t) => t.grossR), avgCostR: avg(list, (t) => t.costR), avgNetR: avg(list, (t) => t.netR) }]));
}
