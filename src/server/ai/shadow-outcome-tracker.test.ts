import { describe, expect, it } from 'vitest';
import { AiReviewStore, type ReviewRecord } from '../db/ai-review-store';
import { openDatabase } from '../db/database';
import { CandleStore, type CandlePort } from '../market/candle-store';
import { candle, HOUR } from '../strategy/candle-fixtures';
import { candidate } from './ai-test-helpers';
import { resolveShadowOutcomes } from './shadow-outcome-tracker';

const T = 1_700_000_000_000 - (1_700_000_000_000 % HOUR);
const quiet = (i: number) => candle(T + i * HOUR, 101, 102, 100.5, 101);
const record = (outcome: ReviewRecord['outcome'], over: Partial<ReviewRecord> = {}): ReviewRecord => ({
  env: 'demo', cycleId: 'c1', candidate: candidate({ candleTs: T }), mode: 'jev+llm', createdAt: T, outcome, stage: 'llm', reasonCode: 'LLM_APPROVE', sizeMultiplier: 1,
  jev: null, llmCalled: false, llmPrompt: null, llm: null, costUsd: 0, note: null, ...over,
});

function deps(candles: ReturnType<typeof candle>[]) {
  const store = new AiReviewStore(openDatabase(':memory:'));
  const market: CandlePort = { candles: async () => candles };
  return { store, args: { store, candleStore: new CandleStore(), market, env: 'demo' as const, now: () => T } };
}

describe('resolveShadowOutcomes', () => {
  it('records the net R of a candidate that fills and reaches its target, whatever the AI decided', async () => {
    // Long entry 100, stop 98, target 104: bar 1 trades through 100, bar 2 reaches 104.
    const candles = [candle(T, 100.2, 101, 100.1, 100.4), candle(T + HOUR, 100.4, 100.8, 99.5, 100.3), candle(T + 2 * HOUR, 100.3, 105, 100.2, 104.5), quiet(3), quiet(4)];
    const { store, args } = deps(candles);
    store.save(record('approve'));
    store.save(record('veto', { candidate: candidate({ candleTs: T, instId: 'SOL-USDT-SWAP' }) }));
    expect(await resolveShadowOutcomes(args)).toBe(2);
    const stats = Object.fromEntries(store.stats('demo').map((s) => [s.outcome, s]));
    expect(stats.approve).toMatchObject({ reviewed: 1, resolved: 1, filled: 1 });
    expect(stats.approve!.avgNetR!).toBeGreaterThan(1.5);
    expect(stats.veto!.resolved).toBe(1);
  });

  it('records a stop-out as a negative R', async () => {
    const candles = [candle(T, 100.2, 101, 100.1, 100.4), candle(T + HOUR, 100.4, 100.8, 99.5, 100.3), candle(T + 2 * HOUR, 99, 99.5, 97, 97.5), quiet(3), quiet(4)];
    const { store, args } = deps(candles);
    store.save(record('approve'));
    await resolveShadowOutcomes(args);
    expect(store.stats('demo')[0]!.avgNetR!).toBeLessThan(-1);
  });

  it('marks an entry that never fills, and leaves trades whose data has not caught up yet', async () => {
    const never = [candle(T, 101, 102, 100.8, 101.5), candle(T + HOUR, 101.5, 102, 101, 101.5), candle(T + 2 * HOUR, 101.5, 102, 101, 101.5), quiet(3)];
    const a = deps(never);
    a.store.save(record('approve'));
    await resolveShadowOutcomes(a.args);
    expect(a.store.stats('demo')[0]).toMatchObject({ resolved: 1, filled: 0, avgNetR: null });

    const fresh = deps([candle(T, 100.2, 101, 100.1, 100.4)]);
    fresh.store.save(record('approve'));
    expect(await resolveShadowOutcomes(fresh.args)).toBe(0);
    expect(fresh.store.unresolved('demo', 10)).toHaveLength(1);
  });

  it('ignores errors and budget stops: they are not an AI judgement', async () => {
    const { store, args } = deps([quiet(0)]);
    store.save(record('error'));
    store.save(record('budget'));
    expect(store.unresolved('demo', 10)).toHaveLength(0);
    expect(await resolveShadowOutcomes(args)).toBe(0);
  });
});
