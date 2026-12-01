import type { Regime } from '../../shared/decision-types';
import type { HistoryStore } from '../db/history-store';
import { WINDOW, contiguousTail } from '../market/candle-store';
import type { Candle } from '../okx/okx-types';
import { aggregateCandles } from '../strategy/aggregate-candles';
import { classifyRegimeAt } from '../strategy/market-regime';
import { buildPairContext, buildSeries, type PairContext } from '../strategy/pair-series';
import { detectBreakout, detectTrendPullback, type RawSetup } from '../strategy/setup-detectors';
import type { StrategyConfig } from '../strategy/strategy-config';

const H1 = 3_600_000;
const H4 = 4 * H1;
const D1 = 24 * H1;
/** 24h quote volume (USDT) below which exits are charged the higher slippage. */
const LOW_LIQUIDITY_USD = 50_000_000;
const WARMUP_BARS = 250;

/** Signal and trend bar sizes of a backtest. The BTC regime is always evaluated on 4H bars. */
export interface Timeframe {
  signalMs: number;
  trendMs: number;
  /** Minimum signal bars a pair needs to be included (about 80 days). */
  minBars: number;
}

export const TIMEFRAMES = {
  '1h': { signalMs: H1, trendMs: H4, minBars: 2000 },
  '4h': { signalMs: H4, trendMs: D1, minBars: 500 },
} as const satisfies Record<string, Timeframe>;

export type TimeframeName = keyof typeof TIMEFRAMES;

export interface PairData {
  instId: string;
  /** Duration of one signal candle. */
  barMs: number;
  ctx: PairContext;
  lowLiquidity: boolean;
  funding: Map<number, number>;
}

export interface RawSignal {
  pair: PairData;
  index: number;
  /** Decision time: the close of the signal candle. */
  closeTs: number;
  setup: RawSetup;
}

/** Regime of BTC at the close of each 4H bar, evaluated on the same trailing WINDOW the live scanner uses. */
export interface RegimeTimeline {
  closeTs: number[];
  regime: Regime[];
}

export function buildRegimeTimeline(btc4h: Candle[], cfg: StrategyConfig['regime']): RegimeTimeline {
  const closeTs: number[] = [];
  const regime: Regime[] = [];
  for (let j = WINDOW - 1; j < btc4h.length; j++) {
    const window = btc4h.slice(j - WINDOW + 1, j + 1);
    closeTs.push(btc4h[j]!.ts + H4);
    regime.push(classifyRegimeAt(buildSeries(window), WINDOW - 1, cfg).regime);
  }
  return { closeTs, regime };
}

/** Regime known at `ts` (last 4H close <= ts), or 'unknown' before the timeline starts. */
export function regimeAt(timeline: RegimeTimeline, ts: number): Regime {
  let lo = 0;
  let hi = timeline.closeTs.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (timeline.closeTs[mid]! <= ts) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found < 0 ? 'unknown' : timeline.regime[found]!;
}

export function loadPair(history: HistoryStore, instId: string, donchianBars: number, tf: Timeframe = TIMEFRAMES['1h']): PairData | null {
  const c1h = contiguousTail(history.candles(instId), H1);
  const signal = tf.signalMs === H1 ? c1h : aggregateCandles(c1h, H1, tf.signalMs);
  if (signal.length < tf.minBars) return null;
  const trend = aggregateCandles(signal, tf.signalMs, tf.trendMs);
  const recent = c1h.slice(-24 * 30);
  const avgDailyUsd = recent.reduce((a, c) => a + c.volQuote, 0) / (recent.length / 24);
  return {
    instId,
    barMs: tf.signalMs,
    ctx: buildPairContext(signal, trend, donchianBars, tf.signalMs, tf.trendMs),
    lowLiquidity: avgDailyUsd < LOW_LIQUIDITY_USD,
    funding: history.funding(instId),
  };
}

/** Every pullback and breakout setup the detectors find, independent of any tunable that the grid sweeps. */
export function generateSignals(pairs: PairData[], cfg: StrategyConfig): RawSignal[] {
  const out: RawSignal[] = [];
  for (const pair of pairs) {
    const { ctx, instId } = pair;
    const n = ctx.h1.candles.length;
    for (let i = WARMUP_BARS; i < n - 1; i++) {
      for (const direction of ['long', 'short'] as const) {
        const setups = [detectTrendPullback(ctx, i, instId, direction, cfg.pullback), detectBreakout(ctx, i, instId, direction, cfg.breakout)];
        for (const setup of setups) if (setup) out.push({ pair, index: i, closeTs: ctx.h1.candles[i]!.ts + pair.barMs, setup });
      }
    }
  }
  return out.sort((a, b) => a.closeTs - b.closeTs);
}
