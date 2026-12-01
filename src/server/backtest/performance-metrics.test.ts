import { describe, expect, it } from 'vitest';
import { computeMetrics, equityFactor, type Trade } from './performance-metrics';

const DAY = 86_400_000;
const trade = (netR: number, exitDay: number, riskFrac = 0.02): Trade => ({
  instId: 'X', setup: 'trend_pullback', direction: 'long', score: 70, signalTs: exitDay * DAY, entryTs: exitDay * DAY, exitTs: exitDay * DAY, exitReason: 'TP',
  grossR: netR, costR: 0, netR, riskFrac,
});

describe('equityFactor', () => {
  it('risks 1% of equity per R when the stop is wide enough', () => {
    expect(equityFactor({ netR: 2, riskFrac: 0.02 })).toBeCloseTo(1.02, 10);
    expect(equityFactor({ netR: -1, riskFrac: 0.02 })).toBeCloseTo(0.99, 10);
  });

  it('caps notional at 1x equity when the stop is tighter than 1%', () => {
    // riskFrac 0.4% => 1x notional would only risk 0.4%, so -1R costs 0.4% not 1%.
    expect(equityFactor({ netR: -1, riskFrac: 0.004 })).toBeCloseTo(0.996, 10);
  });
});

describe('computeMetrics', () => {
  const trades = [trade(2, 1), trade(-1, 2), trade(-1, 3), trade(2, 4)];
  const m = computeMetrics(trades, 0, 30 * DAY);

  it('computes expectancy, win rate and profit factor from net R', () => {
    expect(m.trades).toBe(4);
    expect(m.expectancyR).toBeCloseTo(0.5, 10);
    expect(m.winRate).toBe(0.5);
    expect(m.profitFactor).toBeCloseTo(2, 10);
    expect(m.tradesPerMonth).toBeCloseTo(4, 10);
  });

  it('compounds equity and measures drawdown from the peak', () => {
    const expected = 1.02 * 0.99 * 0.99 * 1.02 - 1;
    expect(m.totalReturnPct).toBeCloseTo(expected * 100, 8);
    const peak = 1.02;
    expect(m.maxDrawdownPct).toBeCloseTo(((peak - peak * 0.99 * 0.99) / peak) * 100, 8);
  });

  it('handles no trades and all winners', () => {
    expect(computeMetrics([], 0, 30 * DAY)).toMatchObject({ trades: 0, expectancyR: 0, profitFactor: 0, maxDrawdownPct: 0, sharpe: 0 });
    expect(computeMetrics([trade(1, 1), trade(1, 2)], 0, 30 * DAY).profitFactor).toBe(Infinity);
  });

  it('does not depend on the order trades are passed in', () => {
    expect(computeMetrics([...trades].reverse(), 0, 30 * DAY)).toEqual(m);
  });

  it('sharpe is positive for steady winners and negative for steady losers', () => {
    const daily = (r: number) => Array.from({ length: 60 }, (_, i) => trade(r + (i % 2 ? 0.1 : -0.1), i + 1));
    expect(computeMetrics(daily(0.5), 0, 61 * DAY).sharpe).toBeGreaterThan(5);
    expect(computeMetrics(daily(-0.5), 0, 61 * DAY).sharpe).toBeLessThan(-5);
  });
});
