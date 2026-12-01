import type { FillRow, LegRow, RebalanceRow } from '../db/xs-store';
import { WEEK_MS } from './xs-executor';

export interface LedgerRebalance {
  row: RebalanceRow;
  /** Positions held before trading that week (previous book only). */
  legs: LegRow[];
  fills: FillRow[];
}

export interface LedgerWeek {
  boundaryTs: number;
  equity: number;
  /** Price change on the held legs, using fill prices where we traded and exchange marks otherwise. */
  pnl: number;
  funding: number;
  fees: number;
  ret: number;
  legs: number;
  /** Held legs with no usable start or end price; their PnL is missing from `pnl`. */
  unpriced: number;
}

/**
 * Realized weekly returns of the demo book. Week i runs from rebalance i to i+1 and needs both, so the latest week is not
 * included until the next rebalance has been recorded. Costs of rebalance i (fees, slippage vs reference) count in week i,
 * as in the backtest; slippage is already inside the fill prices.
 */
export function buildLedger(rebalances: LedgerRebalance[]): LedgerWeek[] {
  const weeks: LedgerWeek[] = [];
  for (let i = 0; i + 1 < rebalances.length; i++) {
    const cur = rebalances[i]!;
    const next = rebalances[i + 1]!;
    if (next.row.boundaryTs !== cur.row.boundaryTs + WEEK_MS || cur.row.status === 'missed' || next.row.status === 'missed' || !cur.row.equity) continue;

    const filled = cur.fills.filter((f) => f.status === 'filled' && f.fillSz);
    const pos = new Map(cur.legs.map((l) => [l.instId, l.pos]));
    for (const f of filled) pos.set(f.instId, (pos.get(f.instId) ?? 0) + (f.side === 'buy' ? 1 : -1) * f.fillSz!);

    let pnl = 0;
    let funding = 0;
    let legs = 0;
    let unpriced = 0;
    for (const [instId, size] of pos) {
      if (Math.abs(size) < 1e-12) continue;
      legs++;
      const open = filled.find((f) => f.instId === instId && f.kind === 'open');
      const curLeg = cur.legs.find((l) => l.instId === instId);
      const nextLeg = next.legs.find((l) => l.instId === instId);
      const close = next.fills.find((f) => f.instId === instId && f.kind === 'close' && f.status === 'filled');
      const start = open?.fillPx ?? curLeg?.markPx;
      const end = close?.fillPx ?? nextLeg?.markPx;
      const ctVal = curLeg?.ctVal ?? open?.ctVal ?? nextLeg?.ctVal;
      if (start == null || end == null || ctVal == null) {
        unpriced++;
        continue;
      }
      pnl += size * ctVal * (end - start);
      funding += (nextLeg?.fundingFee ?? 0) - (open ? 0 : (curLeg?.fundingFee ?? 0));
    }
    const fees = filled.reduce((a, f) => a + (f.fee ?? 0), 0);
    weeks.push({ boundaryTs: cur.row.boundaryTs, equity: cur.row.equity, pnl, funding, fees, ret: (pnl + funding + fees) / cur.row.equity, legs, unpriced });
  }
  return weeks;
}

export interface ExecutionStats {
  attempted: number;
  filled: number;
  /** Legs the planner declined to send (price gap, minimum size, foreign position, ...). */
  skipped: number;
  /** Filled share of every intended leg, skipped ones included. */
  fillRate: number;
  /** Mean adverse price difference vs the venue price at planning time, as a fraction. */
  avgSlippage: number;
  avgFeeRate: number;
  /** Slippage plus fee per traded leg, comparable with the model's takerFee + slippage. */
  avgCostPerLeg: number;
}

export function executionStats(rebalances: LedgerRebalance[]): ExecutionStats {
  const all = rebalances.flatMap((r) => r.fills);
  const orders = all.filter((f) => f.status !== 'skipped');
  const skipped = all.length - orders.length;
  // Slippage is measured against the venue's own price: the real-market reference can differ from demo prices by several percent.
  const bench = (f: FillRow) => f.venuePx ?? f.refPx;
  const done = orders.filter((f) => f.status === 'filled' && f.fillPx && f.fillSz && bench(f) > 0);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const slip = done.map((f) => (f.side === 'buy' ? f.fillPx! / bench(f) - 1 : 1 - f.fillPx! / bench(f)));
  const feeRate = done.map((f) => Math.abs(f.fee ?? 0) / (f.fillPx! * f.fillSz! * f.ctVal));
  return {
    attempted: orders.length,
    filled: orders.filter((f) => f.status === 'filled').length,
    skipped,
    fillRate: all.length ? orders.filter((f) => f.status === 'filled').length / all.length : 1,
    avgSlippage: mean(slip),
    avgFeeRate: mean(feeRate),
    avgCostPerLeg: mean(slip) + mean(feeRate),
  };
}
