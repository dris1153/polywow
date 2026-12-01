import { describe, expect, it } from 'vitest';
import type { Candle } from '../okx/okx-types';
import { candle } from '../strategy/candle-fixtures';
import { evaluateXsGate, runXsMomentum, xsConfig, xsMetrics, type XsPair, type XsPeriod } from './xs-momentum';

const H = 3_600_000;
const DAY = 24 * H;
const DAYS = 70;

/** Deterministic pair whose price compounds by `drift` every hour; volumeUsdPerDay is spread evenly over the hours. */
function pair(instId: string, drift: number, volumeUsdPerDay = 60_000_000, bars = DAYS * 24): XsPair {
  const candles: Candle[] = [];
  let price = 100;
  for (let i = 0; i < bars; i++) {
    const next = price * (1 + drift);
    candles.push(candle(i * H, price, Math.max(price, next), Math.min(price, next), next, volumeUsdPerDay / 24));
    price = next;
  }
  return { instId, candles };
}

/** Twelve pairs with strictly ordered drifts: P0 weakest ... P11 strongest. */
const universe = () => Array.from({ length: 12 }, (_, i) => pair(`P${i}`, (i - 5.5) * 0.00005));
const run = (pairs: XsPair[], over = {}) => runXsMomentum(pairs, 0, DAYS * DAY, { ...xsConfig, ...over });

describe('runXsMomentum', () => {
  const periods = run(universe());

  it('rebalances weekly on epoch-aligned boundaries once 14 days of history exist', () => {
    expect(periods.map((p) => p.startTs / DAY)).toEqual([21, 28, 35, 42, 49, 56, 63]);
    expect(periods.every((p) => p.endTs - p.startTs === 7 * DAY)).toBe(true);
  });

  it('goes long the strongest and short the weakest (top/bottom 20%, at least 3 per side)', () => {
    expect(periods[0]!.eligible).toBe(12);
    expect(periods[0]!.longs.sort()).toEqual(['P11', 'P10', 'P9'].sort());
    expect(periods[0]!.shorts.sort()).toEqual(['P0', 'P1', 'P2'].sort());
  });

  it('charges entry costs once and nothing while the same names are held', () => {
    const w = xsConfig.sidePct / 3;
    expect(periods[0]!.tradedLegs).toBe(6);
    expect(periods[0]!.cost).toBeCloseTo(6 * w * (xsConfig.takerFee + xsConfig.slippage), 10);
    for (const p of periods.slice(1)) {
      expect(p.tradedLegs).toBe(0);
      expect(p.cost).toBe(0);
    }
  });

  it('computes weighted leg returns from the held week', () => {
    const w = xsConfig.sidePct / 3;
    const weekly = (d: number) => (1 + d) ** (7 * 24) - 1;
    const p = periods[0]!;
    const expectedLong = w * (weekly(5.5 * 0.00005) + weekly(4.5 * 0.00005) + weekly(3.5 * 0.00005));
    const expectedShort = w * (weekly(0.00005 * 5.5) + weekly(0.00005 * 4.5) + weekly(0.00005 * 3.5)); // shorts profit by the same magnitudes (negative drifts)
    expect(p.longGross).toBeGreaterThan(0);
    expect(p.longGross).toBeCloseTo(expectedLong, 6);
    expect(p.shortGross).toBeGreaterThan(0);
    expect(p.shortGross).toBeLessThan(expectedShort * 1.05);
    expect(p.net).toBeCloseTo(p.longGross + p.shortGross - p.cost, 12);
  });

  it('only ranks pairs that are liquid and fully covered at that moment', () => {
    const late = pair('NEW', 0.001);
    const withExtras = [...universe(), pair('THIN', 0.001, 1_000_000), { ...late, candles: late.candles.filter((c) => c.ts >= 12 * DAY) }];
    const p = run(withExtras)[0]!;
    expect(p.eligible).toBe(12); // THIN fails the volume floor; NEW has no data before day 12, so the 14d window at t=21d is incomplete
    expect([...p.longs, ...p.shorts]).not.toContain('THIN');
  });

  it('stays flat (and pays to close) when too few pairs are eligible', () => {
    const few = universe().slice(0, 8);
    const flat = run(few);
    expect(flat.every((p) => p.longs.length === 0 && p.net === 0 && p.cost === 0)).toBe(true);

    // Enough pairs at first, then liquidity dries up: the book is closed with a cost in the first flat period.
    const drying = universe().map((p, i) => (i < 4 ? { ...p, candles: p.candles.map((c) => (c.ts >= 40 * DAY ? { ...c, volQuote: 1 } : c)) } : p));
    const ps = run(drying, { minEligible: 12 });
    expect(ps[0]!.longs.length).toBe(3);
    const firstFlat = ps.find((p) => p.longs.length === 0)!;
    expect(firstFlat.cost).toBeGreaterThan(0);
    expect(firstFlat.net).toBe(-firstFlat.cost);
  });

  it('counts a missing exit price as a flat leg instead of inventing a return', () => {
    const truncated = universe().map((p) => (p.instId === 'P11' ? { ...p, candles: p.candles.filter((c) => c.ts < 25 * DAY) } : p));
    const p = run(truncated)[0]!;
    expect(p.longs).toContain('P11');
    const w = xsConfig.sidePct / 3;
    const weekly = (d: number) => (1 + d) ** (7 * 24) - 1;
    expect(p.longGross).toBeCloseTo(w * (weekly(4.5 * 0.00005) + weekly(3.5 * 0.00005)), 6); // P11 contributes 0
  });
});

describe('xsMetrics and evaluateXsGate', () => {
  const period = (i: number, net: number, eligible = 30): XsPeriod => ({
    startTs: i * 7 * DAY, endTs: (i + 1) * 7 * DAY, eligible, longs: ['A'], shorts: ['B'], longGross: net / 2, shortGross: net / 2, cost: 0, net, tradedLegs: 2,
  });

  it('summarizes returns, drawdown and the lower confidence bound', () => {
    const m = xsMetrics([period(0, 0.02), period(1, -0.01), period(2, 0.02), period(3, -0.01)]);
    expect(m.meanNet).toBeCloseTo(0.005, 10);
    expect(m.totalReturnPct).toBeCloseTo((1.02 * 0.99 * 1.02 * 0.99 - 1) * 100, 8);
    expect(m.maxDrawdownPct).toBeCloseTo(1, 8);
    expect(m.hitRate).toBe(0.5);
    expect(m.lowerBound90).toBeLessThan(m.meanNet);
    expect(xsMetrics([])).toMatchObject({ periods: 0, meanNet: 0, sharpe: 0 });
  });

  it('passes a steady winner and fails a loser, reporting every check', () => {
    const steady = Array.from({ length: 90 }, (_, i) => period(i, 0.01 + (i % 2 ? 0.002 : -0.002)));
    const good = evaluateXsGate(steady);
    expect(good.status).toBe('PASS');
    expect(good.checks).toHaveLength(6);

    const bad = evaluateXsGate(steady.map((p) => ({ ...p, net: -p.net })));
    expect(bad.status).toBe('FAIL');
    expect(bad.checks.filter((c) => !c.pass).length).toBeGreaterThanOrEqual(4);
  });

  it('fails when too few periods or too few eligible pairs', () => {
    expect(evaluateXsGate(Array.from({ length: 20 }, (_, i) => period(i, 0.01))).status).toBe('FAIL');
    const thin = evaluateXsGate(Array.from({ length: 90 }, (_, i) => period(i, 0.01 + (i % 2 ? 0.002 : -0.002), 12)));
    expect(thin.checks.find((c) => c.name === 'Median eligible pairs')!.pass).toBe(false);
  });
});
