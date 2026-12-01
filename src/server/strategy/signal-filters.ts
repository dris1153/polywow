import type { ReasonCode, Regime } from '../../shared/decision-types';
import type { PortfolioLimits, PortfolioState } from '../risk/portfolio-limits';
import { checkEntryAllowed } from '../risk/portfolio-limits';
import type { PairContext } from './pair-series';
import type { RawSetup } from './setup-detectors';
import type { StrategyConfig } from './strategy-config';

export interface FilterContext {
  pair: PairContext;
  /** 1H index of the signal bar. */
  index: number;
  regime: Regime;
  portfolio: PortfolioState;
  limits: PortfolioLimits;
  /** Current funding rate per 8h as a fraction (0.0001 = 0.01%). */
  fundingRate: number | null;
}

export interface FilterReject {
  reasonCode: Extract<ReasonCode, 'AGAINST_REGIME' | 'FUNDING_CROWDED' | 'LOW_VOLATILITY' | 'OVEREXTENDED' | 'BAD_RISK_DISTANCE' | 'HAS_POSITION' | 'PORTFOLIO_FULL' | 'TRADING_HALTED'>;
  reasonText: string;
  metrics: Record<string, number>;
}

/** First failing filter, or null when the candidate may proceed to ranking. Order = cheapest and most decisive first. */
export function applyFilters(setup: RawSetup, ctx: FilterContext, cfg: StrategyConfig['filters']): FilterReject | null {
  const entryCheck = checkEntryAllowed(ctx.portfolio, setup.instId, ctx.limits);
  if (!entryCheck.ok) return { reasonCode: entryCheck.reasonCode, reasonText: entryCheck.reasonText, metrics: {} };

  const long = setup.direction === 'long';
  if ((long && ctx.regime !== 'bull') || (!long && ctx.regime !== 'bear')) {
    return { reasonCode: 'AGAINST_REGIME', reasonText: `${setup.direction} setup but BTC regime is ${ctx.regime}`, metrics: {} };
  }

  const { h1 } = ctx.pair;
  const i = ctx.index;
  const atr = h1.atr14[i]!;
  const atrPct = (atr / h1.close[i]!) * 100;
  if (atrPct < cfg.minAtrPct1h) {
    return { reasonCode: 'LOW_VOLATILITY', reasonText: `1H ATR ${atrPct.toFixed(2)}% is below ${cfg.minAtrPct1h}%`, metrics: { atrPct } };
  }

  const extension = Math.abs(h1.close[i]! - h1.ema20[i]!) / atr;
  if (extension > cfg.maxExtensionAtr) {
    return { reasonCode: 'OVEREXTENDED', reasonText: `Price is ${extension.toFixed(1)} ATR from EMA20`, metrics: { extensionAtr: extension } };
  }

  const riskAtr = Math.abs(setup.entry - setup.stopLoss) / atr;
  if (riskAtr < cfg.minRiskAtr || riskAtr > cfg.maxRiskAtr) {
    return { reasonCode: 'BAD_RISK_DISTANCE', reasonText: `Stop is ${riskAtr.toFixed(1)} ATR away (allowed ${cfg.minRiskAtr}-${cfg.maxRiskAtr})`, metrics: { riskAtr } };
  }

  if (ctx.fundingRate !== null) {
    const fundingPct = ctx.fundingRate * 100;
    if ((long && fundingPct > cfg.maxFundingPct) || (!long && fundingPct < -cfg.maxFundingPct)) {
      return { reasonCode: 'FUNDING_CROWDED', reasonText: `Funding ${fundingPct.toFixed(3)}% per 8h is crowded on the ${setup.direction} side`, metrics: { fundingPct } };
    }
  }
  return null;
}
