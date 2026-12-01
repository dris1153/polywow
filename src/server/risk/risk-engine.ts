import type { Direction, ReasonCode } from '../../shared/decision-types';
import { checkEntryAllowed, type PortfolioLimits } from './portfolio-limits';
import { SIZING, sizePosition, type SizeResult } from './position-sizer';

export interface RiskInput {
  instId: string;
  entry: number;
  stopLoss: number;
  direction: Direction;
  sizeMult: number;
  account: { equity: number; availBal: number; dayStartEquity?: number; peakEquity?: number };
  /** Instruments with a position or a pending entry, with their notional in USDT. */
  open: { instId: string; notional: number }[];
  spec: { ctVal: number; lotSz: number; minSz: number };
  limits: PortfolioLimits;
}

export type RiskDecision = SizeResult | { ok: false; reasonCode: Extract<ReasonCode, 'HAS_POSITION' | 'PORTFOLIO_FULL' | 'TRADING_HALTED' | 'SL_BEYOND_LIQUIDATION'>; reasonText: string };

/** A stop farther than this share of the isolated-margin liquidation distance (1 / leverage) could be skipped by liquidation. */
const MAX_STOP_OF_LIQ_DISTANCE = 0.8;

/** Portfolio limits first, then the stop-vs-liquidation sanity check, then sizing. Pure: the caller supplies live account numbers. */
export function assessEntry(i: RiskInput): RiskDecision {
  const state = { openInstIds: i.open.map((o) => o.instId), equity: i.account.equity, dayStartEquity: i.account.dayStartEquity, peakEquity: i.account.peakEquity };
  const allowed = checkEntryAllowed(state, i.instId, i.limits);
  if (!allowed.ok) return allowed;

  const stopFraction = Math.abs(i.entry - i.stopLoss) / i.entry;
  if (stopFraction > MAX_STOP_OF_LIQ_DISTANCE / SIZING.leverage) {
    return { ok: false, reasonCode: 'SL_BEYOND_LIQUIDATION', reasonText: `Stop is ${(stopFraction * 100).toFixed(1)}% away, too close to the ${SIZING.leverage}x liquidation price` };
  }
  return sizePosition({ ...i.account, entry: i.entry, stopLoss: i.stopLoss, sizeMult: i.sizeMult, ...i.spec, openNotional: i.open.reduce((a, o) => a + o.notional, 0) });
}
