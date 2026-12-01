import type { Candidate, Regime } from '../../shared/decision-types';
import type { PairContext } from './pair-series';
import type { RawSetup } from './setup-detectors';

export interface ScoreContext {
  pair: PairContext;
  index: number;
  regime: Regime;
  fundingRate: number | null;
  /** Open-interest change vs the previous scan in percent, null on the first scan. */
  oiChangePct: number | null;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Score 0-100: trend strength 25 + alignment 20 + volume 20 + structure 20 + funding/OI 15. */
export function scoreSetup(setup: RawSetup, ctx: ScoreContext): Candidate {
  const { h1, h4 } = ctx.pair;
  const i = ctx.index;
  const j = ctx.pair.h4IndexFor1h[i]!;
  const long = setup.direction === 'long';
  const facts = [...setup.facts];

  const adx4h = h4.adx14[j] ?? NaN;
  const trend = Number.isNaN(adx4h) ? 0 : clamp01((adx4h - 15) / 25) * 25;

  const stacked = long ? h4.ema20[j]! > h4.ema50[j]! && h4.ema50[j]! > h4.ema200[j]! : h4.ema20[j]! < h4.ema50[j]! && h4.ema50[j]! < h4.ema200[j]!;
  const above1h = long ? h1.close[i]! > h1.ema50[i]! : h1.close[i]! < h1.ema50[i]!;
  const regimeAligned = (long && ctx.regime === 'bull') || (!long && ctx.regime === 'bear');
  const alignment = (stacked ? 7 : 0) + (above1h ? 6 : 0) + (regimeAligned ? 7 : 0);
  if (stacked) facts.push('4H EMAs are fully stacked in the trade direction');
  if (regimeAligned) facts.push(`BTC regime is ${ctx.regime}, aligned with the ${setup.direction}`);

  const volRatio = h1.candles[i]!.volQuote / (h1.volSma20[i - 1] ?? NaN);
  const volume = Number.isNaN(volRatio) ? 0 : clamp01((volRatio - 0.8) / 1.2) * 20;

  const riskAtr = Math.abs(setup.entry - setup.stopLoss) / h1.atr14[i]!;
  const structure = clamp01((setup.rr - 1) / 2) * 10 + (riskAtr >= 1 && riskAtr <= 2.5 ? 10 : clamp01(1 - Math.abs(riskAtr - 1.75) / 2) * 6);

  let fundingOi = 0;
  if (ctx.fundingRate === null) facts.push('Funding rate unavailable; funding term scored 0');
  if (ctx.fundingRate !== null) {
    const against = long ? ctx.fundingRate : -ctx.fundingRate;
    fundingOi += against <= 0 ? 8 : against <= 0.0001 ? 6 : against <= 0.0003 ? 3 : 0;
    facts.push(`Funding ${(ctx.fundingRate * 100).toFixed(3)}% per 8h`);
  }
  if (ctx.oiChangePct !== null) {
    const priceUp = h1.close[i]! > h1.close[i - 1]!;
    if (ctx.oiChangePct > 0 && priceUp === long) fundingOi += 7;
    facts.push(`Open interest ${ctx.oiChangePct >= 0 ? '+' : ''}${ctx.oiChangePct.toFixed(1)}% since the last scan`);
  }

  const scoreBreakdown = {
    trend: round1(trend),
    alignment: round1(alignment),
    volume: round1(volume),
    structure: round1(structure),
    fundingOi: round1(fundingOi),
  };
  const score = round1(Object.values(scoreBreakdown).reduce((a, b) => a + b, 0));
  return { ...setup, facts, score, scoreBreakdown };
}

const round1 = (v: number) => Math.round(v * 10) / 10;
