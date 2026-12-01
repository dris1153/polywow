import { describe, expect, it } from 'vitest';
import type { FillRow, LegRow } from '../db/xs-store';
import { WEEK_MS } from './xs-executor';
import { buildLedger, executionStats, type LedgerRebalance } from './xs-ledger';

const T0 = 5 * WEEK_MS;
const leg = (instId: string, pos: number, markPx: number, fundingFee = 0): LegRow => ({ instId, pos, markPx, fundingFee, ctVal: 1 });
const fill = (over: Partial<FillRow>): FillRow => ({ clOrdId: 'x', instId: 'A', kind: 'open', side: 'buy', sz: 10, refPx: 100, venuePx: null, ctVal: 1, status: 'filled', fillPx: 100, fillSz: 10, fee: -1, note: null, ...over });
const reb = (week: number, legs: LegRow[], fills: FillRow[], over = {}): LedgerRebalance => ({
  row: { id: week + 1, env: 'demo', boundaryTs: T0 + week * WEEK_MS, status: 'executed', equity: 10_000, book: null, note: null, ...over },
  legs,
  fills,
});

describe('buildLedger', () => {
  it('prices entries at fill, held legs at marks, exits at fill, and adds funding and fees', () => {
    const weeks = buildLedger([
      reb(0, [], [fill({ instId: 'A', fillPx: 100 }), fill({ clOrdId: 'y', instId: 'B', side: 'sell', fillPx: 50, fillSz: 20, fee: -1 })]),
      reb(1, [leg('A', 10, 110, 2), leg('B', -20, 45, -1)], [fill({ clOrdId: 'c', instId: 'B', kind: 'close', side: 'buy', fillPx: 46, fillSz: 20, fee: -1 })]),
      reb(2, [leg('A', 10, 105, 5)], []),
    ]);
    expect(weeks).toHaveLength(2);
    // Week 0: A +10 x (110-100) = +100; B -20 x (46-50) = +80 (exit filled at 46, not the 45 mark); funding 2 + (-1); fees -2.
    expect(weeks[0]).toMatchObject({ pnl: 180, funding: 1, fees: -2, legs: 2, unpriced: 0 });
    expect(weeks[0]!.ret).toBeCloseTo((180 + 1 - 2) / 10_000, 12);
    // Week 1: only A is held: 10 x (105-110) = -50, funding 5-2 = 3, fees -1 (the close fill of B).
    expect(weeks[1]).toMatchObject({ pnl: -50, funding: 3, fees: -1, legs: 1 });
  });

  it('skips weeks without a recorded next rebalance or around a missed week', () => {
    expect(buildLedger([reb(0, [], [])])).toEqual([]);
    expect(buildLedger([reb(0, [], [fill({})]), reb(2, [leg('A', 10, 100)], [])])).toEqual([]);
    expect(buildLedger([reb(0, [], [fill({})]), reb(1, [leg('A', 10, 100)], [], { status: 'missed' })])).toEqual([]);
  });

  it('counts held legs it cannot price instead of inventing a return', () => {
    const [w] = buildLedger([reb(0, [leg('A', 10, 100)], []), reb(1, [], [])]);
    expect(w).toMatchObject({ pnl: 0, unpriced: 1 });
  });
});

describe('executionStats', () => {
  it('benchmarks slippage against the venue price when it is known', () => {
    const stats = executionStats([reb(0, [], [fill({ refPx: 50, venuePx: 100, fillPx: 100.1, fee: -0.5005 })])]);
    expect(stats.avgSlippage).toBeCloseTo(0.001, 6);
  });

  it('measures adverse slippage and fee rate per filled leg and the fill rate', () => {
    const stats = executionStats([
      reb(0, [], [
        fill({ side: 'buy', refPx: 100, fillPx: 100.1, fillSz: 10, fee: -0.5005 }), // +0.1% slippage, 0.05% fee
        fill({ clOrdId: 'y', side: 'sell', refPx: 100, fillPx: 99.9, fillSz: 10, fee: -0.4995 }), // +0.1% slippage, 0.05% fee
        fill({ clOrdId: 'z', status: 'failed', fillPx: null, fillSz: null, fee: null }),
        fill({ clOrdId: 's', kind: 'skip', status: 'skipped', sz: 0, fillPx: null, fillSz: null, fee: null }),
      ]),
    ]);
    expect(stats).toMatchObject({ attempted: 3, filled: 2, skipped: 1 });
    expect(stats.fillRate).toBeCloseTo(2 / 4, 10); // the skipped leg counts as intended but unfilled
    expect(stats.avgSlippage).toBeCloseTo(0.001, 6);
    expect(stats.avgFeeRate).toBeCloseTo(0.0005, 6);
    expect(stats.avgCostPerLeg).toBeCloseTo(0.0015, 6);
  });
});
