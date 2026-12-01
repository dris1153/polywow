import type { Regime } from '../../shared/decision-types';
import type { Series } from './pair-series';
import type { StrategyConfig } from './strategy-config';

export interface RegimeResult {
  regime: Regime;
  facts: string[];
}

/** Regime of the BTC 4H series at index j (use the last index live, any index in a backtest). */
export function classifyRegimeAt(btc4h: Series, j: number, cfg: StrategyConfig['regime']): RegimeResult {
  const { slopeLookbackBars, atrPctLookbackBars, shockPercentile } = cfg;
  const fast = btc4h.ema50[j];
  const slow = btc4h.ema200[j];
  const prevFast = btc4h.ema50[j - slopeLookbackBars];
  const atr = btc4h.atr14[j];
  const close = btc4h.close[j];

  if ([fast, slow, prevFast, atr, close].some((v) => v === undefined || Number.isNaN(v))) {
    return { regime: 'unknown', facts: ['Not enough BTC 4H history to classify the market'] };
  }

  const atrPct = (atr! / close!) * 100;
  const window: number[] = [];
  for (let k = Math.max(0, j - atrPctLookbackBars + 1); k <= j; k++) {
    const a = btc4h.atr14[k];
    if (a !== undefined && !Number.isNaN(a)) window.push((a / btc4h.close[k]!) * 100);
  }
  const rank = window.filter((v) => v <= atrPct).length / window.length;

  if (rank >= shockPercentile) {
    return { regime: 'shock', facts: [`BTC 4H volatility is extreme: ATR ${atrPct.toFixed(2)}% is in the top ${((1 - shockPercentile) * 100).toFixed(0)}% of recent bars`] };
  }
  const slopeUp = fast! > prevFast!;
  if (fast! > slow! && close! > slow! && slopeUp) {
    return { regime: 'bull', facts: ['BTC 4H uptrend: EMA50 above EMA200, price above EMA200, EMA50 rising'] };
  }
  if (fast! < slow! && close! < slow! && !slopeUp) {
    return { regime: 'bear', facts: ['BTC 4H downtrend: EMA50 below EMA200, price below EMA200, EMA50 falling'] };
  }
  return { regime: 'chop', facts: ['BTC 4H has no clear trend: EMA50/EMA200 and price do not agree'] };
}
