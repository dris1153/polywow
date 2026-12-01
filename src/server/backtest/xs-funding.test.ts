import { describe, expect, it } from 'vitest';
import { candle } from '../strategy/candle-fixtures';
import { fundingSignal, type FundingPoint } from './xs-funding';
import { indexPair, momentumSignal, runXsMomentum, selectBook, xsConfig, type XsPair } from './xs-momentum';

const H = 3_600_000;
const DAY = 24 * H;
const WEEK = 7 * DAY;
const T = 10 * WEEK; // a rebalance boundary (multiple of 7 days)

/** Flat price, 24M USDT per day: every pair is liquid and a pure funding play. */
const flat = (id: string, from: number, to: number): XsPair => ({
  instId: id,
  candles: Array.from({ length: Math.round((to - from) / H) }, (_, i) => candle(from + i * H, 100, 100, 100, 100, 1_000_000)),
});

/** Eight-hourly settlements at a constant rate. */
const settlements = (rate: number, from: number, to: number): FundingPoint[] => {
  const out: FundingPoint[] = [];
  for (let ts = Math.ceil(from / (8 * H)) * 8 * H; ts <= to; ts += 8 * H) out.push({ ts, rate });
  return out;
};

const ids = Array.from({ length: 12 }, (_, i) => `P${String(i).padStart(2, '0')}-USDT-SWAP`);
const rateOf = (i: number) => i * 0.0001;
const universe = (from: number, to: number) => ids.map((id) => flat(id, from, to));
const funding = (from: number, to: number) => new Map(ids.map((id, i) => [id, settlements(rateOf(i), from, to)]));

describe('fundingSignal', () => {
  it('shorts the highest funding and longs the lowest', () => {
    const f = fundingSignal(funding(T - 20 * DAY, T + 2 * WEEK));
    const book = selectBook(universe(T - 20 * DAY, T + 2 * WEEK).map(indexPair), T, xsConfig, f);
    expect(book.longs.map((r) => r.id).sort()).toEqual(ids.slice(0, 3));
    expect(book.shorts.map((r) => r.id).sort()).toEqual(ids.slice(9));
  });

  it('earns funding on the short leg and pays it on the long leg, on top of price and costs', () => {
    const to = T + 2 * WEEK;
    const periods = runXsMomentum(universe(T - 20 * DAY, to), T, to, xsConfig, fundingSignal(funding(T - 20 * DAY, to)));
    expect(periods).toHaveLength(2);
    // 21 eight-hourly settlements in (t, t+7d]; longs are P00..P02, shorts P09..P11; weight 0.5 / 3 per name.
    const expected = (0.5 / 3) * 21 * 0.0001 * (9 + 10 + 11 - (0 + 1 + 2));
    expect(periods[0]!.funding).toBeCloseTo(expected, 12);
    expect(periods[0]!.longGross + periods[0]!.shortGross).toBeCloseTo(0, 12); // flat prices
    expect(periods[0]!.net).toBeCloseTo(expected - periods[0]!.cost, 12);
    expect(periods[1]!.cost).toBe(0); // unchanged names carry over: no second set of costs
  });

  it('leaves a pair unranked without enough settlements in the signal window', () => {
    const series = funding(T - 20 * DAY, T + WEEK);
    series.set(ids[0]!, settlements(0.0001, T - 3 * DAY, T + WEEK)); // only 9 settlements in (t-7d, t]
    const book = selectBook(universe(T - 20 * DAY, T + WEEK).map(indexPair), T, xsConfig, fundingSignal(series));
    expect(book.ranked.map((r) => r.id)).not.toContain(ids[0]);
    expect(book.ranked).toHaveLength(11);
  });

  it('ignores pairs that have no funding series at all', () => {
    const series = funding(T - 20 * DAY, T + WEEK);
    series.delete(ids[5]!);
    const book = selectBook(universe(T - 20 * DAY, T + WEEK).map(indexPair), T, xsConfig, fundingSignal(series));
    expect(book.ranked).toHaveLength(11);
  });

  it('counts a settlement exactly at t in the signal and one exactly at t+7d in the holding week', () => {
    const series = new Map([[ids[0]!, [{ ts: T, rate: 0.01 }, { ts: T + WEEK, rate: 0.02 }]]]);
    const p = indexPair(flat(ids[0]!, T - 20 * DAY, T + 2 * WEEK));
    const f = fundingSignal(series);
    expect(f.longFunding!(p, T, WEEK)).toBeCloseTo(-0.02, 12); // t+7d paid in the holding week; the one at t was not
    expect(f.score(p, T)).toBeUndefined(); // 1 settlement in the window is below the minimum
  });
});

describe('momentum is unchanged by the signal hook', () => {
  it('uses the lookback return by default', () => {
    const up: XsPair = { instId: 'UP-USDT-SWAP', candles: Array.from({ length: 400 }, (_, i) => candle(T - 20 * DAY + i * H, 100 + i, 100 + i, 100 + i, 100 + i, 1_000_000)) };
    const p = indexPair(up);
    expect(momentumSignal().score(p, T - 20 * DAY + 399 * H)).toBeGreaterThan(0);
  });
});
