/** Every tunable threshold lives here so the backtester can sweep it and the config hash can gate live trading. */
export interface StrategyConfig {
  universe: { minListedDays: number };
  liquidity: { minQuoteVolUsd24h: number; maxSpreadPct: number; topN: number };
  regime: { slopeLookbackBars: number; atrPctLookbackBars: number; shockPercentile: number };
  pullback: { touchAtrMult: number; touchLookbackBars: number; rsiLevel: number; rsiLookbackBars: number; swingBars: number; slBufferAtr: number; rewardR: number };
  breakout: { donchianBars: number; volMult: number; minAdx4h: number; slAtr: number; rewardR: number };
  filters: { maxFundingPct: number; minAtrPct1h: number; maxExtensionAtr: number; minRiskAtr: number; maxRiskAtr: number };
  rank: { minScore: number; topN: number };
  /** Portfolio rules shared with the backtester and the risk engine (percent values). */
  limits: { maxPositions: number; dailyLossPct: number; drawdownPct: number };
}

export const strategyConfig: StrategyConfig = {
  universe: { minListedDays: 30 },
  liquidity: { minQuoteVolUsd24h: 5_000_000, maxSpreadPct: 0.05, topN: 80 },
  regime: { slopeLookbackBars: 6, atrPctLookbackBars: 180, shockPercentile: 0.95 },
  pullback: { touchAtrMult: 0.5, touchLookbackBars: 3, rsiLevel: 45, rsiLookbackBars: 3, swingBars: 10, slBufferAtr: 0.2, rewardR: 2 },
  breakout: { donchianBars: 20, volMult: 1.5, minAdx4h: 20, slAtr: 1.5, rewardR: 2.5 },
  filters: { maxFundingPct: 0.05, minAtrPct1h: 0.4, maxExtensionAtr: 3, minRiskAtr: 0.5, maxRiskAtr: 3.5 },
  rank: { minScore: 60, topN: 3 },
  limits: { maxPositions: 3, dailyLossPct: 3, drawdownPct: 10 },
};
