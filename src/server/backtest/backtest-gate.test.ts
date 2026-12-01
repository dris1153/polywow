import { describe, expect, it } from 'vitest';
import { openDatabase } from '../db/database';
import { strategyConfig } from '../strategy/strategy-config';
import { BacktestReportStore, configHash, defaultThresholds, evaluateGate, isLiveAllowed, type BacktestReport } from './backtest-gate';
import { defaultCostModel } from './fill-simulator';
import type { Metrics } from './performance-metrics';
import type { FoldResult } from './walk-forward';

const good: Metrics = { trades: 150, winRate: 0.45, expectancyR: 0.2, expectancySe: 0.05, profitFactor: 1.5, totalReturnPct: 30, maxDrawdownPct: 12, sharpe: 1.5, tradesPerMonth: 8 };
const fold = (returnPct: number): FoldResult => ({
  trainFrom: 0, trainTo: 1, testFrom: 1, testTo: 2, chosen: { minScore: 60, regimeMode: 'strict', setups: 'both' },
  trainMetrics: good, tunedTest: good, defaultTest: { ...good, totalReturnPct: returnPct },
});

describe('evaluateGate', () => {
  const folds = [fold(5), fold(3), fold(-1), fold(2), fold(4)];

  it('passes when every check passes', () => {
    const gate = evaluateGate(good, folds, { pairs: 18 });
    expect(gate.status).toBe('PASS');
    expect(gate.checks.every((c) => c.pass)).toBe(true);
  });

  it.each([
    ['too few trades', { trades: 99 }],
    ['thin expectancy', { expectancyR: 0.09 }],
    ['low profit factor', { profitFactor: 1.1 }],
    ['deep drawdown', { maxDrawdownPct: 21 }],
  ])('fails on %s', (_label, over) => {
    const gate = evaluateGate({ ...good, ...over }, folds, { pairs: 18 });
    expect(gate.status).toBe('FAIL');
    expect(gate.checks.filter((c) => !c.pass)).toHaveLength(1);
  });

  it('fails when too few folds are profitable', () => {
    expect(evaluateGate(good, [fold(5), fold(-1), fold(-2), fold(-3)], { pairs: 18 }).status).toBe('FAIL');
    expect(evaluateGate(good, [], { pairs: 18 }).status).toBe('FAIL');
  });

  it('boundary values pass (inclusive thresholds)', () => {
    const edge = { ...good, trades: defaultThresholds.minTrades, expectancyR: defaultThresholds.minExpectancyR, profitFactor: defaultThresholds.minProfitFactor, maxDrawdownPct: defaultThresholds.maxDrawdownPct };
    expect(evaluateGate({ ...edge, expectancySe: 0.01 }, folds, { pairs: 18 }).status).toBe('PASS');
  });

  it('rejects an expectancy that does not clear its own noise (90% lower bound)', () => {
    const gate = evaluateGate({ ...good, expectancyR: 0.12, expectancySe: 0.1 }, folds, { pairs: 18 });
    expect(gate.status).toBe('FAIL');
    expect(gate.checks.filter((c) => !c.pass).map((c) => c.name)).toEqual(['Expectancy lower bound, 90% (R)']);
  });

  it('rejects too few folds or too thin a universe', () => {
    expect(evaluateGate(good, [fold(5), fold(4), fold(3)], { pairs: 18 }).checks.find((c) => c.name === 'Walk-forward folds')!.pass).toBe(false);
    expect(evaluateGate(good, folds, { pairs: 3 }).checks.find((c) => c.name === 'Pairs in universe')!.pass).toBe(false);
  });
});

describe('configHash', () => {
  it('is stable and changes with any strategy or cost assumption', () => {
    const base = configHash(strategyConfig, defaultCostModel);
    expect(configHash(strategyConfig, defaultCostModel)).toBe(base);
    expect(configHash({ ...strategyConfig, rank: { ...strategyConfig.rank, minScore: 61 } }, defaultCostModel)).not.toBe(base);
    expect(configHash(strategyConfig, { ...defaultCostModel, takerFee: 0.0006 })).not.toBe(base);
    expect(configHash(strategyConfig, defaultCostModel, { ...defaultThresholds, minExpectancyR: 0.05 })).not.toBe(base); // a loosened gate must not inherit an old PASS
    expect(configHash(strategyConfig, defaultCostModel, defaultThresholds, { trainMonths: 3, testMonths: 1, stepMonths: 1, minTrainTrades: 5 })).not.toBe(base);
    expect(configHash(strategyConfig, defaultCostModel, defaultThresholds, undefined, '4h')).not.toBe(base); // a 4H pass never unlocks the 1H live config
  });
});

describe('report store and live gate', () => {
  const report = (status: 'PASS' | 'FAIL', hash: string, createdAt: number): BacktestReport => ({
    createdAt, timeframe: '1h', label: 'test', configHash: hash, attempt: 1, range: { from: 0, to: createdAt }, pairs: 3, notes: [], strategy: strategyConfig, cost: defaultCostModel,
    thresholds: defaultThresholds, gate: { status, checks: [] },
    walkForward: { folds: [], pooledTuned: good, pooledDefault: good, fullDefault: good, combosPerFold: 54, breakdown: { bySetup: {}, byDirection: {} } },
  });
  const NOW = 1_000_000_000_000;

  it('round-trips reports and counts attempts', () => {
    const store = new BacktestReportStore(openDatabase(':memory:'));
    expect(store.count()).toBe(0);
    const id = store.save(report('PASS', 'h1', NOW));
    store.save(report('FAIL', 'h2', NOW + 1));
    expect(store.count()).toBe(2);
    expect(store.get(id)?.configHash).toBe('h1');
    expect(store.get(999)).toBeNull();
    expect(store.list().map((r) => r.status)).toEqual(['FAIL', 'PASS']);
    expect(store.latest()?.configHash).toBe('h2');
  });

  it('allows live only for a recent PASS of exactly the current config', () => {
    const store = new BacktestReportStore(openDatabase(':memory:'));
    expect(isLiveAllowed(store, 'h1', NOW).allowed).toBe(false); // no report

    store.save(report('PASS', 'h1', NOW));
    expect(isLiveAllowed(store, 'h1', NOW + 1000)).toMatchObject({ allowed: true });
    expect(isLiveAllowed(store, 'other', NOW + 1000)).toMatchObject({ allowed: false, reason: expect.stringMatching(/changed/) });
    expect(isLiveAllowed(store, 'h1', NOW + 46 * 86_400_000)).toMatchObject({ allowed: false, reason: expect.stringMatching(/older than 45 days/) });

    store.save(report('FAIL', 'h1', NOW + 2));
    expect(isLiveAllowed(store, 'h1', NOW + 1000)).toMatchObject({ allowed: false, reason: expect.stringMatching(/failed/) });
  });
});
