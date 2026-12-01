import { BAR_MS, lastClosedOpenTs, type CandleStore } from '../market/candle-store';
import { classifyRegimeAt, type RegimeResult } from '../strategy/market-regime';
import { buildPairContext, buildSeries, type PairContext } from '../strategy/pair-series';
import { detectSetup, type RawSetup } from '../strategy/setup-detectors';
import type { StrategyConfig } from '../strategy/strategy-config';
import type { MarketPort } from './scan-cycle';

export const MIN_HISTORY_BARS = 60;

type Deps = { market: MarketPort; candleStore: CandleStore; config: StrategyConfig };

export type PairOutcome =
  | { status: 'setup'; setup: RawSetup; pair: PairContext }
  | { status: 'no_setup' }
  | { status: 'stale'; detail: string }
  | { status: 'data_error'; detail: string };

/** Pure data gathering + detection for one pair; the caller records events so a stale pair can be retried. */
export async function evaluatePair(deps: Deps, instId: string, now: number): Promise<PairOutcome> {
  try {
    const [c1h, c4h] = await Promise.all([deps.candleStore.refresh(deps.market, instId, '1H'), deps.candleStore.refresh(deps.market, instId, '4H')]);
    if (c1h.length < MIN_HISTORY_BARS || c4h.length < MIN_HISTORY_BARS) {
      return { status: 'data_error', detail: `Only ${c1h.length} contiguous 1H / ${c4h.length} 4H candles available` };
    }
    if (c1h.at(-1)!.ts < lastClosedOpenTs(now, BAR_MS['1H'])) return { status: 'stale', detail: 'Latest closed 1H candle is missing' };
    if (c4h.at(-1)!.ts < lastClosedOpenTs(now, BAR_MS['4H'])) return { status: 'stale', detail: 'Latest closed 4H candle is missing' };

    const pair = buildPairContext(c1h, c4h, deps.config.breakout.donchianBars);
    const setup = detectSetup(pair, c1h.length - 1, instId, deps.config);
    return setup ? { status: 'setup', setup, pair } : { status: 'no_setup' };
  } catch (err) {
    return { status: 'data_error', detail: err instanceof Error ? err.message : String(err) };
  }
}

export type RegimeOutcome = ({ stale: false } & RegimeResult) | { stale: true };

const REGIME_INSTRUMENT = 'BTC-USDT-SWAP';

export async function evaluateRegime(deps: Deps, now: number): Promise<RegimeOutcome> {
  const candles = await deps.candleStore.refresh(deps.market, REGIME_INSTRUMENT, '4H');
  if (!candles.at(-1) || candles.at(-1)!.ts < lastClosedOpenTs(now, BAR_MS['4H'])) return { stale: true };
  return { stale: false, ...classifyRegimeAt(buildSeries(candles), candles.length - 1, deps.config.regime) };
}
