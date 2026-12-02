import { describe, expect, it } from 'vitest';
import { longPullbackFixture, pairContextFrom } from './candle-fixtures';
import { applyFilters, type FilterContext } from './signal-filters';
import { detectTrendPullback } from './setup-detectors';
import { scoreSetup } from './setup-scoring';
import { strategyConfig as cfg } from './strategy-config';

const pair = pairContextFrom(longPullbackFixture());
const index = pair.h1.candles.length - 1;
const setup = detectTrendPullback(pair, index, 'X-USDT-SWAP', 'long', cfg.pullback)!;

const base: FilterContext = { pair, index, regime: 'bull', portfolio: { openInstIds: [] }, limits: cfg.limits, fundingRate: 0.00005 };
const reject = (ctx: Partial<FilterContext>, filters = cfg.filters) => applyFilters(setup, { ...base, ...ctx }, filters)?.reasonCode ?? null;

describe('applyFilters', () => {
  it('fixture itself is a valid setup that passes every filter', () => {
    expect(setup).not.toBeNull();
    expect(reject({})).toBeNull();
  });

  it('rejects against the BTC regime', () => {
    expect(reject({ regime: 'bear' })).toBe('AGAINST_REGIME');
    expect(reject({ regime: 'chop' })).toBe('AGAINST_REGIME');
  });

  it('rejects crowded funding on the trade side only', () => {
    expect(reject({ fundingRate: 0.0006 })).toBe('FUNDING_CROWDED');
    expect(reject({ fundingRate: -0.0006 })).toBeNull(); // negative funding favours longs
    expect(reject({ fundingRate: null })).toBeNull(); // unknown funding does not block
  });

  it('rejects by portfolio state', () => {
    expect(reject({ portfolio: { openInstIds: ['X-USDT-SWAP'] } })).toBe('HAS_POSITION');
    expect(reject({ portfolio: { openInstIds: ['A', 'B', 'C'] } })).toBe('PORTFOLIO_FULL');
    expect(reject({ portfolio: { openInstIds: [], equity: 96, dayStartEquity: 100 } })).toBe('TRADING_HALTED');
  });

  it('rejects low volatility, overextension and a bad stop distance via thresholds', () => {
    expect(reject({}, { ...cfg.filters, minAtrPct1h: 50 })).toBe('LOW_VOLATILITY');
    expect(reject({}, { ...cfg.filters, maxExtensionAtr: 0.001 })).toBe('OVEREXTENDED');
    expect(reject({}, { ...cfg.filters, minRiskAtr: 100 })).toBe('BAD_RISK_DISTANCE');
  });
});

describe('applyFilters metrics', () => {
  const metricsOf = (ctx: Partial<FilterContext>, filters = cfg.filters) => applyFilters(setup, { ...base, ...ctx }, filters)!.metrics;

  it('carry the value, the violated threshold and its direction', () => {
    expect(metricsOf({ fundingRate: 0.0006 })).toMatchObject({ value: 0.06, threshold: cfg.filters.maxFundingPct, kind: 'max', unit: 'pct' });
    expect(metricsOf({}, { ...cfg.filters, minAtrPct1h: 50 })).toMatchObject({ threshold: 50, kind: 'min', unit: 'pct' });
    expect(metricsOf({}, { ...cfg.filters, maxExtensionAtr: 0.0001 })).toMatchObject({ threshold: 0.0001, kind: 'max', unit: 'atr' });
    const tooClose = metricsOf({}, { ...cfg.filters, minRiskAtr: 99 });
    const tooFar = metricsOf({}, { ...cfg.filters, maxRiskAtr: 0.0001 });
    expect(tooClose).toMatchObject({ threshold: 99, kind: 'min', unit: 'atr' });
    expect(tooFar).toMatchObject({ threshold: 0.0001, kind: 'max', unit: 'atr' });
  });
});

describe('scoreSetup', () => {
  const score = (over: Partial<Parameters<typeof scoreSetup>[1]> = {}) =>
    scoreSetup(setup, { pair, index, regime: 'bull', fundingRate: 0, oiChangePct: null, ...over });

  it('breakdown sums to the score and stays within 0-100', () => {
    const s = score();
    expect(Object.values(s.scoreBreakdown).reduce((a, b) => a + b, 0)).toBeCloseTo(s.score, 1);
    expect(s.score).toBeGreaterThan(0);
    expect(s.score).toBeLessThanOrEqual(100);
  });

  it('rewards an aligned regime and uncrowded funding, and records facts', () => {
    expect(score({ regime: 'bull' }).scoreBreakdown.alignment).toBeGreaterThan(score({ regime: 'chop' }).scoreBreakdown.alignment!);
    expect(score({ fundingRate: 0 }).scoreBreakdown.fundingOi).toBeGreaterThan(score({ fundingRate: 0.0005 }).scoreBreakdown.fundingOi!);
    expect(score({ oiChangePct: 5 }).facts.some((f) => f.includes('Open interest'))).toBe(true);
  });

  it('does not mutate the raw setup facts', () => {
    const before = [...setup.facts];
    score({ oiChangePct: 5 });
    expect(setup.facts).toEqual(before);
  });
});
