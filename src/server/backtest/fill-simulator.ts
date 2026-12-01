import type { Direction } from '../../shared/decision-types';
import type { Candle } from '../okx/okx-types';

const HOUR_MS = 3_600_000;
const FUNDING_INTERVAL_MS = 8 * HOUR_MS;

/** Conservative defaults; every number is a fraction of notional unless stated. */
export interface CostModel {
  makerFee: number;
  takerFee: number;
  exitSlippage: number;
  lowLiquiditySlippage: number;
  /** Charged per 8h settlement when no realized funding is cached; always a cost, regardless of side. */
  fallbackFundingPer8h: number;
  /** 'limit': post-only at the signal price, may never fill. 'market': taker order at the next candle's open. */
  entryMode: 'limit' | 'market';
  entryValidBars: number;
  timeStopBars: number;
  breakevenAtR: number;
}

export const defaultCostModel: CostModel = {
  makerFee: 0.0002,
  takerFee: 0.0005,
  exitSlippage: 0.0005,
  lowLiquiditySlippage: 0.001,
  fallbackFundingPer8h: 0.0001,
  entryMode: 'limit',
  entryValidBars: 2,
  timeStopBars: 48,
  breakevenAtR: 1,
};

export interface SimInput {
  candles: Candle[];
  /** Duration of one candle; defaults to 1H. */
  barMs?: number;
  /** Index of the signal candle; the order is placed at its close. */
  signalIndex: number;
  direction: Direction;
  entry: number;
  stopLoss: number;
  rewardR: number;
  fundingByTs?: Map<number, number>;
  lowLiquidity?: boolean;
}

export type ExitReason = 'SL' | 'BE' | 'TP' | 'TIME';

export type SimResult =
  | { filled: false; occupiedUntilTs: number }
  | {
      filled: true;
      exitReason: ExitReason;
      entryTs: number;
      exitTs: number;
      occupiedUntilTs: number;
      grossR: number;
      costR: number;
      netR: number;
      /** Stop distance as a fraction of entry price. */
      riskFrac: number;
    }
  /** The data ended before the trade resolved; callers must drop it rather than guess. */
  | { filled: 'open' };

const coverage = new WeakMap<Map<number, number>, { min: number; max: number }>();

/** Fixed per-8h cost for periods the realized-funding cache does not cover. */
function gridFallback(from: number, to: number, fallback: number): number {
  let cost = 0;
  for (let s = Math.floor(from / FUNDING_INTERVAL_MS) * FUNDING_INTERVAL_MS + FUNDING_INTERVAL_MS; s <= to; s += FUNDING_INTERVAL_MS) cost += fallback;
  return cost;
}

/**
 * Funding paid over (from, to]. Uses the cached realized settlements wherever they exist (intervals vary by instrument: 1h/2h/4h/8h)
 * and the fixed fallback before/after the cached range.
 */
function fundingCost(from: number, to: number, long: boolean, cached: Map<number, number> | undefined, fallback: number): number {
  if (!cached || cached.size === 0) return gridFallback(from, to, fallback);
  let range = coverage.get(cached);
  if (!range) {
    const keys = [...cached.keys()];
    range = { min: Math.min(...keys), max: Math.max(...keys) };
    coverage.set(cached, range);
  }
  let cost = 0;
  if (from < range.min) cost += gridFallback(from, Math.min(to, range.min - 1), fallback);
  for (const [ts, rate] of cached) if (ts > from && ts <= to) cost += long ? rate : -rate;
  if (to > range.max) cost += gridFallback(Math.max(from, range.max), to, fallback);
  return cost;
}

/**
 * Replays one trade on 1H candles. Conservative rules:
 * - the entry limit fills only if price trades THROUGH it within `entryValidBars` bars, with no price improvement;
 * - on the fill bar only the stop is checked: target and breakeven are not armed (order of events inside the bar is unknown);
 * - when stop and target are both inside one bar the stop wins; stop gaps exit at the open;
 * - exits are market orders paying taker fee and slippage.
 */
export function simulateTrade(input: SimInput, cost: CostModel = defaultCostModel): SimResult {
  const { candles, signalIndex, direction, stopLoss, rewardR } = input;
  const long = direction === 'long';
  const market = cost.entryMode === 'market';
  const barMs = input.barMs ?? HOUR_MS;
  const signalClose = candles[signalIndex]!.ts + barMs;

  let fillIndex = -1;
  let entry = input.entry;
  if (market) {
    const next = candles[signalIndex + 1];
    if (!next) return { filled: 'open' };
    // Market entry pays the exit-side slippage too: price moves against the taker.
    entry = next.open * (1 + (long ? 1 : -1) * (input.lowLiquidity ? cost.lowLiquiditySlippage : cost.exitSlippage));
    if (long ? entry <= stopLoss : entry >= stopLoss) return { filled: false, occupiedUntilTs: signalClose + barMs };
    fillIndex = signalIndex + 1;
  } else {
    for (let k = signalIndex + 1; k <= signalIndex + cost.entryValidBars && k < candles.length; k++) {
      const c = candles[k]!;
      if (long ? c.low < entry : c.high > entry) {
        fillIndex = k;
        break;
      }
    }
  }
  const risk = Math.abs(entry - stopLoss);
  const target = long ? entry + rewardR * risk : entry - rewardR * risk;
  if (fillIndex < 0) {
    if (signalIndex + cost.entryValidBars >= candles.length) return { filled: 'open' };
    return { filled: false, occupiedUntilTs: signalClose + cost.entryValidBars * barMs };
  }

  let stop = stopLoss;
  let breakeven = false;
  let exit: { index: number; price: number; reason: ExitReason } | null = null;

  for (let k = fillIndex; k < candles.length && !exit; k++) {
    const c = candles[k]!;
    const stopHit = long ? c.low <= stop : c.high >= stop;
    if (stopHit) {
      const gapped = long ? c.open < stop : c.open > stop;
      exit = { index: k, price: gapped ? c.open : stop, reason: breakeven ? 'BE' : 'SL' };
    } else if (k > fillIndex && (long ? c.high >= target : c.low <= target)) {
      exit = { index: k, price: target, reason: 'TP' };
    } else if (k - fillIndex >= cost.timeStopBars) {
      exit = { index: k, price: c.close, reason: 'TIME' };
    } else if (k > fillIndex && !breakeven && (long ? c.high >= entry + cost.breakevenAtR * risk : c.low <= entry - cost.breakevenAtR * risk)) {
      breakeven = true;
      stop = entry;
    }
  }
  if (!exit) return { filled: 'open' };

  const entryTs = candles[fillIndex]!.ts + barMs;
  const exitTs = candles[exit.index]!.ts + barMs;
  const grossR = ((long ? exit.price - entry : entry - exit.price) / risk);
  const riskFrac = risk / entry;
  const slippage = input.lowLiquidity ? cost.lowLiquiditySlippage : cost.exitSlippage;
  const entryFee = market ? cost.takerFee : cost.makerFee;
  const costFrac = entryFee + cost.takerFee + slippage + fundingCost(entryTs, exitTs, long, input.fundingByTs, cost.fallbackFundingPer8h);
  const costR = costFrac / riskFrac;
  return { filled: true, exitReason: exit.reason, entryTs, exitTs, occupiedUntilTs: exitTs, grossR, costR, netR: grossR - costR, riskFrac };
}
