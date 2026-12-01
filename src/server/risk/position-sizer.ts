import type { ReasonCode } from '../../shared/decision-types';

/** Hard-coded safety rules (percent of equity, multiples of equity). Not tunable at runtime on purpose. */
export const SIZING = { riskPct: 1, maxPositionNotionalMult: 1, maxTotalNotionalMult: 3, marginUsage: 0.9, leverage: 3 } as const;

export interface SizeInput {
  /** USDT account equity (not totalEq: on demo that includes many other currencies). */
  equity: number;
  /** USDT available balance. */
  availBal: number;
  entry: number;
  stopLoss: number;
  ctVal: number;
  lotSz: number;
  minSz: number;
  /** 1 for approve, 0.5 for the AI's reduce. */
  sizeMult: number;
  /** Notional of everything already open or pending, in USDT. */
  openNotional: number;
}

export type SizeResult =
  | { ok: true; contracts: number; notional: number; margin: number; riskUsd: number }
  | { ok: false; reasonCode: Extract<ReasonCode, 'SIZE_BELOW_MIN' | 'INSUFFICIENT_MARGIN' | 'EXPOSURE_LIMIT'>; reasonText: string };

/** Decimal places of a step such as 0.01 or 1e-7 (String() would print the latter in exponent form). */
export function decimalsOf(step: number): number {
  const [mantissa, exponent] = step.toExponential().split('e');
  return Math.max(0, (mantissa!.split('.')[1]?.length ?? 0) - Number(exponent));
}

/** Largest multiple of `lot` that does not exceed `value`, free of float noise (1e-9 tolerates 0.3 / 0.1 style quotients). */
export function floorToLot(value: number, lot: number): number {
  return Number((Math.floor(value / lot + 1e-9) * lot).toFixed(decimalsOf(lot)));
}

export function sizePosition(i: SizeInput): SizeResult {
  const riskPerContract = Math.abs(i.entry - i.stopLoss) * i.ctVal;
  const byRisk = floorToLot((i.equity * (SIZING.riskPct / 100) * i.sizeMult) / riskPerContract, i.lotSz);
  const byNotional = floorToLot((i.equity * SIZING.maxPositionNotionalMult) / (i.entry * i.ctVal), i.lotSz);
  const contracts = Math.min(byRisk, byNotional);
  if (!(contracts >= i.minSz)) return { ok: false, reasonCode: 'SIZE_BELOW_MIN', reasonText: `Size ${contracts} is below the minimum ${i.minSz} contracts` };

  const notional = contracts * i.ctVal * i.entry;
  if (i.openNotional + notional > SIZING.maxTotalNotionalMult * i.equity) {
    return { ok: false, reasonCode: 'EXPOSURE_LIMIT', reasonText: `Total notional ${(i.openNotional + notional).toFixed(0)} would exceed ${SIZING.maxTotalNotionalMult}x equity (${(SIZING.maxTotalNotionalMult * i.equity).toFixed(0)})` };
  }
  const margin = notional / SIZING.leverage;
  if (margin > SIZING.marginUsage * i.availBal) {
    return { ok: false, reasonCode: 'INSUFFICIENT_MARGIN', reasonText: `Margin ${margin.toFixed(2)} exceeds ${SIZING.marginUsage * 100}% of available ${i.availBal.toFixed(2)}` };
  }
  return { ok: true, contracts, notional, margin, riskUsd: contracts * riskPerContract };
}
