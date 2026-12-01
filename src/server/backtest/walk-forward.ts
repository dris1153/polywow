import type { StrategyConfig } from '../strategy/strategy-config';
import { breakdownBy, computeMetrics, type Breakdown, type Metrics, type Trade } from './performance-metrics';
import { simulatePortfolio, type Combo, type SimulationOptions } from './portfolio-simulator';
import type { RawSignal } from './signal-generator';

export const DAY_MS = 86_400_000;
const MONTH_MS = 30 * DAY_MS;

export interface WalkForwardOptions {
  trainMonths: number;
  testMonths: number;
  stepMonths: number;
  /** A train window with fewer trades than this cannot elect a tuned combo. */
  minTrainTrades: number;
}

export const defaultWalkForward: WalkForwardOptions = { trainMonths: 6, testMonths: 2, stepMonths: 2, minTrainTrades: 30 };

export interface FoldResult {
  trainFrom: number;
  trainTo: number;
  testFrom: number;
  testTo: number;
  chosen: Combo;
  trainMetrics: Metrics;
  tunedTest: Metrics;
  defaultTest: Metrics;
}

export interface WalkForwardResult {
  folds: FoldResult[];
  /** Tuned params applied out-of-sample, pooled over every test window. */
  pooledTuned: Metrics;
  /** Strategy-config defaults over the same test windows: what live trading would have done. */
  pooledDefault: Metrics;
  /** Defaults over the whole post-warmup history (includes train windows; informational). */
  fullDefault: Metrics;
  combosPerFold: number;
  /** Default-params out-of-sample trades split by setup and direction (gross vs net). */
  breakdown: { bySetup: Record<string, Breakdown>; byDirection: Record<string, Breakdown> };
}

export function defaultCombo(cfg: StrategyConfig): Combo {
  return { minScore: cfg.rank.minScore, regimeMode: 'strict', setups: 'both' };
}

/** 3 x 3 x 2 x 3 = 54 combinations. */
export function gridCombos(): Combo[] {
  const combos: Combo[] = [];
  for (const minScore of [55, 60, 70])
    for (const rewardR of [2, 2.5, 3])
      for (const regimeMode of ['strict', 'off'] as const)
        for (const setups of ['both', 'pullback', 'breakout'] as const) combos.push({ minScore, rewardR, regimeMode, setups });
  return combos;
}

/** Train-window selection criterion: expectancy scaled by sqrt(trades) (a t-statistic proxy) so thin lucky combos lose. */
function fitness(m: Metrics): number {
  return m.expectancyR > 0 ? m.expectancyR * Math.sqrt(m.trades) : -Infinity;
}

export function runWalkForward(
  signals: RawSignal[],
  range: { from: number; to: number },
  sim: SimulationOptions,
  opts: WalkForwardOptions = defaultWalkForward,
): WalkForwardResult {
  const fallback = defaultCombo(sim.cfg);
  const grid = gridCombos();
  const folds: FoldResult[] = [];
  const tunedTrades: Trade[] = [];
  const defaultTrades: Trade[] = [];

  for (let start = range.from; start + (opts.trainMonths + opts.testMonths) * MONTH_MS <= range.to; start += opts.stepMonths * MONTH_MS) {
    const trainTo = start + opts.trainMonths * MONTH_MS;
    const testTo = trainTo + opts.testMonths * MONTH_MS;

    let chosen = fallback;
    let best = -Infinity;
    let trainMetrics = computeMetrics(simulatePortfolio(signals, fallback, start, trainTo, sim).trades, start, trainTo);
    for (const combo of grid) {
      const m = computeMetrics(simulatePortfolio(signals, combo, start, trainTo, sim).trades, start, trainTo);
      if (m.trades >= opts.minTrainTrades && fitness(m) > best) {
        best = fitness(m);
        chosen = combo;
        trainMetrics = m;
      }
    }

    const tuned = simulatePortfolio(signals, chosen, trainTo, testTo, sim).trades;
    const base = simulatePortfolio(signals, fallback, trainTo, testTo, sim).trades;
    tunedTrades.push(...tuned);
    defaultTrades.push(...base);
    folds.push({ trainFrom: start, trainTo, testFrom: trainTo, testTo, chosen, trainMetrics, tunedTest: computeMetrics(tuned, trainTo, testTo), defaultTest: computeMetrics(base, trainTo, testTo) });
  }

  const first = folds[0]?.testFrom ?? range.from;
  const last = folds.at(-1)?.testTo ?? range.to;
  return {
    folds,
    pooledTuned: computeMetrics(tunedTrades, first, last),
    pooledDefault: computeMetrics(defaultTrades, first, last),
    fullDefault: computeMetrics(simulatePortfolio(signals, fallback, range.from, range.to, sim).trades, range.from, range.to),
    combosPerFold: grid.length,
    breakdown: { bySetup: breakdownBy(defaultTrades, (t) => t.setup), byDirection: breakdownBy(defaultTrades, (t) => t.direction) },
  };
}
