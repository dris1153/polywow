import type { ReasonCode } from '../../shared/decision-types';

export interface PortfolioLimits {
  maxPositions: number;
  dailyLossPct: number;
  drawdownPct: number;
}

export interface PortfolioState {
  /** Instruments with an open position or a pending entry order. */
  openInstIds: string[];
  /** Account equity snapshots in USDT; omit when unknown (halt rules are then not evaluated). */
  equity?: number;
  dayStartEquity?: number;
  peakEquity?: number;
}

export type EntryCheck = { ok: true } | { ok: false; reasonCode: Extract<ReasonCode, 'HAS_POSITION' | 'PORTFOLIO_FULL' | 'TRADING_HALTED'>; reasonText: string };

/** Halt reason, or null when trading may continue. Daily loss halts until the next UTC day; drawdown until manual resume. */
export function evaluateHalt(state: PortfolioState, limits: PortfolioLimits): string | null {
  const { equity, dayStartEquity, peakEquity } = state;
  if (equity === undefined) return null;
  if (dayStartEquity && dayStartEquity > 0) {
    const lossPct = ((dayStartEquity - equity) / dayStartEquity) * 100;
    if (lossPct >= limits.dailyLossPct) return `Daily loss ${lossPct.toFixed(2)}% reached the ${limits.dailyLossPct}% limit`;
  }
  if (peakEquity && peakEquity > 0) {
    const ddPct = ((peakEquity - equity) / peakEquity) * 100;
    if (ddPct >= limits.drawdownPct) return `Drawdown ${ddPct.toFixed(2)}% reached the ${limits.drawdownPct}% limit`;
  }
  return null;
}

export function checkEntryAllowed(state: PortfolioState, instId: string, limits: PortfolioLimits): EntryCheck {
  const halt = evaluateHalt(state, limits);
  if (halt) return { ok: false, reasonCode: 'TRADING_HALTED', reasonText: halt };
  if (state.openInstIds.includes(instId)) return { ok: false, reasonCode: 'HAS_POSITION', reasonText: `Already holding or entering ${instId}` };
  if (state.openInstIds.length >= limits.maxPositions) {
    return { ok: false, reasonCode: 'PORTFOLIO_FULL', reasonText: `${state.openInstIds.length}/${limits.maxPositions} positions already open` };
  }
  return { ok: true };
}
