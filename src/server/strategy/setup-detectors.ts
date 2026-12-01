import type { Candidate, Direction, SetupType } from '../../shared/decision-types';
import { highestIn, lowestIn } from './indicators';
import type { PairContext } from './pair-series';
import type { StrategyConfig } from './strategy-config';

export type RawSetup = Omit<Candidate, 'score' | 'scoreBreakdown'>;

const ok = (...values: (number | undefined)[]) => values.every((v) => v !== undefined && !Number.isNaN(v));

function build(
  ctx: PairContext,
  i: number,
  instId: string,
  direction: Direction,
  setup: SetupType,
  stopLoss: number,
  rewardR: number,
  facts: string[],
): RawSetup | null {
  const entry = ctx.h1.close[i]!;
  const risk = direction === 'long' ? entry - stopLoss : stopLoss - entry;
  if (!(risk > 0)) return null;
  const takeProfit = direction === 'long' ? entry + rewardR * risk : entry - rewardR * risk;
  return { instId, direction, setup, entry, stopLoss, takeProfit, rr: rewardR, facts, candleTs: ctx.h1.candles[i]!.ts };
}

/** 4H trend aligned with `direction`: EMA20 vs EMA50 and close vs EMA50 on the last closed 4H candle. */
function trend4h(ctx: PairContext, i: number, direction: Direction): boolean {
  const j = ctx.h4IndexFor1h[i]!;
  if (j < 0) return false;
  const { ema20, ema50, close } = ctx.h4;
  if (!ok(ema20[j], ema50[j], close[j])) return false;
  return direction === 'long' ? ema20[j]! > ema50[j]! && close[j]! > ema50[j]! : ema20[j]! < ema50[j]! && close[j]! < ema50[j]!;
}

export function detectTrendPullback(ctx: PairContext, i: number, instId: string, direction: Direction, cfg: StrategyConfig['pullback']): RawSetup | null {
  const { h1 } = ctx;
  const from = i - cfg.touchLookbackBars + 1;
  if (from < cfg.swingBars || !ok(h1.ema20[i], h1.atr14[i], h1.rsi14[i]) || !trend4h(ctx, i, direction)) return null;

  const long = direction === 'long';
  const atr = h1.atr14[i]!;
  let touched = false;
  for (let k = from; k <= i; k++) {
    if (!ok(h1.ema20[k])) return null;
    const reach = cfg.touchAtrMult * atr;
    if (long ? h1.low[k]! <= h1.ema20[k]! + reach : h1.high[k]! >= h1.ema20[k]! - reach) touched = true;
  }
  if (!touched) return null;
  if (long ? h1.close[i]! <= h1.ema20[i]! : h1.close[i]! >= h1.ema20[i]!) return null;

  const recentRsi = h1.rsi14.slice(i - cfg.rsiLookbackBars, i).filter((v) => !Number.isNaN(v));
  const crossed = long
    ? h1.rsi14[i]! > cfg.rsiLevel && recentRsi.some((v) => v <= cfg.rsiLevel)
    : h1.rsi14[i]! < 100 - cfg.rsiLevel && recentRsi.some((v) => v >= 100 - cfg.rsiLevel);
  if (!crossed) return null;

  const swing = long ? lowestIn(h1.low, i - cfg.swingBars + 1, i) : highestIn(h1.high, i - cfg.swingBars + 1, i);
  const stopLoss = long ? swing - cfg.slBufferAtr * atr : swing + cfg.slBufferAtr * atr;
  const facts = [
    `4H trend ${long ? 'up' : 'down'}: EMA20 ${long ? 'above' : 'below'} EMA50 and price ${long ? 'above' : 'below'} EMA50`,
    `1H pulled back to EMA20 and closed back ${long ? 'above' : 'below'} it`,
    `RSI(14) crossed back ${long ? 'above' : 'below'} ${long ? cfg.rsiLevel : 100 - cfg.rsiLevel} (now ${h1.rsi14[i]!.toFixed(1)})`,
  ];
  return build(ctx, i, instId, direction, 'trend_pullback', stopLoss, cfg.rewardR, facts);
}

export function detectBreakout(ctx: PairContext, i: number, instId: string, direction: Direction, cfg: StrategyConfig['breakout']): RawSetup | null {
  const { h1, h4 } = ctx;
  const j = ctx.h4IndexFor1h[i]!;
  if (i < 1 || !ok(h1.atr14[i], h1.volSma20[i - 1]) || !trend4h(ctx, i, direction)) return null;
  if (!ok(h4.adx14[j]) || h4.adx14[j]! <= cfg.minAdx4h) return null;

  const long = direction === 'long';
  const level = long ? h1.donHigh20[i] : h1.donLow20[i];
  if (!ok(level) || (long ? h1.close[i]! <= level! : h1.close[i]! >= level!)) return null;

  const volRatio = h1.candles[i]!.volQuote / h1.volSma20[i - 1]!;
  if (volRatio <= cfg.volMult) return null;

  const stopLoss = long ? h1.close[i]! - cfg.slAtr * h1.atr14[i]! : h1.close[i]! + cfg.slAtr * h1.atr14[i]!;
  const facts = [
    `1H closed ${long ? 'above' : 'below'} the ${long ? 'highest high' : 'lowest low'} of the last ${cfg.donchianBars} bars`,
    `Volume is ${volRatio.toFixed(1)}x the 20-bar average`,
    `4H trend ${long ? 'up' : 'down'} with ADX ${h4.adx14[j]!.toFixed(0)} (trending)`,
  ];
  return build(ctx, i, instId, direction, 'breakout', stopLoss, cfg.rewardR, facts);
}

/** First matching setup at 1H index i, trying both directions; pullback has priority over breakout. */
export function detectSetup(ctx: PairContext, i: number, instId: string, cfg: StrategyConfig): RawSetup | null {
  for (const direction of ['long', 'short'] as const) {
    const found = detectTrendPullback(ctx, i, instId, direction, cfg.pullback) ?? detectBreakout(ctx, i, instId, direction, cfg.breakout);
    if (found) return found;
  }
  return null;
}
