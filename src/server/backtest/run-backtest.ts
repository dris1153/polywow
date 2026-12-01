import type { HistoryStore } from '../db/history-store';
import type { StrategyConfig } from '../strategy/strategy-config';
import { BacktestReportStore, configHash, defaultThresholds, evaluateGate, type BacktestReport, type GateThresholds } from './backtest-gate';
import { defaultCostModel, type CostModel } from './fill-simulator';
import { DAY_MS, defaultWalkForward, runWalkForward, type WalkForwardOptions } from './walk-forward';
import { aggregate4h } from '../strategy/aggregate-candles';
import { contiguousTail } from '../market/candle-store';
import { TIMEFRAMES, buildRegimeTimeline, generateSignals, loadPair, type PairData, type TimeframeName } from './signal-generator';

export interface RunOptions {
  cfg: StrategyConfig;
  /** Signal timeframe; defaults to '1h' (what the live scanner runs). */
  timeframe?: TimeframeName;
  label?: string;
  cost?: CostModel;
  thresholds?: GateThresholds;
  walkForward?: WalkForwardOptions;
  onProgress?: (msg: string) => void;
}

const REGIME_INSTRUMENT = 'BTC-USDT-SWAP';

/** Holding rules scale with the bar: 48 x 1H = 2 days, 18 x 4H = 3 days. Fixed up front, not tuned per result. */
export function costModelFor(timeframe: TimeframeName): CostModel {
  return timeframe === '4h' ? { ...defaultCostModel, timeStopBars: 18 } : defaultCostModel;
}
const H1 = 3_600_000;

export function runBacktest(history: HistoryStore, reports: BacktestReportStore, opts: RunOptions): { id: number; report: BacktestReport } {
  const { cfg } = opts;
  const timeframe = opts.timeframe ?? '1h';
  const tf = TIMEFRAMES[timeframe];
  const cost = opts.cost ?? costModelFor(timeframe);
  const say = opts.onProgress ?? (() => {});

  const pairs: PairData[] = [];
  for (const instId of history.instruments()) {
    const pair = loadPair(history, instId, cfg.breakout.donchianBars, tf);
    if (pair) pairs.push(pair);
  }
  const btc = pairs.find((p) => p.instId === REGIME_INSTRUMENT);
  if (!btc) throw new Error(`${REGIME_INSTRUMENT} history is required for the regime filter. Run npm run history:sync.`);
  say(`loaded ${pairs.length} pairs`);

  // The regime is always BTC on 4H bars, whatever the signal timeframe, so every timeframe shares one definition.
  const timeline = buildRegimeTimeline(aggregate4h(contiguousTail(history.candles(REGIME_INSTRUMENT), H1)), cfg.regime);
  const from = timeline.closeTs[0];
  const to = btc.ctx.h1.candles.at(-1)!.ts + btc.barMs;
  const wf = opts.walkForward ?? defaultWalkForward;
  if (from === undefined || to - from < (wf.trainMonths + wf.testMonths) * 30 * DAY_MS) {
    throw new Error('Not enough history for one walk-forward fold. Sync more months.');
  }

  const signals = generateSignals(pairs, cfg);
  say(`${signals.length} raw signals; running walk-forward`);
  const walkForward = runWalkForward(signals, { from, to }, { cfg, cost, timeline }, wf);
  const gate = evaluateGate(walkForward.pooledDefault, walkForward.folds, { pairs: pairs.length }, opts.thresholds ?? defaultThresholds);

  const report: BacktestReport = {
    createdAt: Date.now(),
    timeframe,
    label: opts.label ?? `${timeframe} signals with the strategy-config defaults`,
    configHash: configHash(cfg, cost, opts.thresholds ?? defaultThresholds, wf, timeframe),
    attempt: reports.count() + 1,
    range: { from, to },
    pairs: pairs.length,
    notes: [
      'Survivorship bias: the universe is today\'s liquid pairs; delisted instruments are absent, so results are optimistic.',
      'Funding and open-interest score terms are unavailable historically and count as 0 (the live score can be up to 15 points higher). OKX keeps only about a month of realized funding; older periods use a fixed 0.01% per-8h cost, charged to shorts too.',
      'Universe = crypto perps (instCategory 1) above the live liquidity floor today; pairs with shorter history only contribute from their listing date.',
      'The strategy defaults were designed with all of this data in view, so the out-of-sample gate is only partly out-of-sample; there is no untouched holdout. Each re-run is an attempt.',
      'Entry is a post-only limit filled only when price trades through it; stop wins ties inside a candle; exits pay taker fee + slippage.',
      'Pair indicators use full history; the BTC regime uses the same trailing 300-bar window as live.',
      'The gate judges strategy-config defaults over the out-of-sample test windows. Tuned results are informational.',
    ],
    strategy: cfg,
    cost,
    thresholds: opts.thresholds ?? defaultThresholds,
    gate,
    walkForward,
  };
  return { id: reports.save(report), report };
}
