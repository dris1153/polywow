import { beforeEach, describe, expect, it } from 'vitest';
import { AiReviewStore } from '../db/ai-review-store';
import { openDatabase } from '../db/database';
import { AiGate, defaultGateThresholds, type AiGateConfig } from './ai-gate';
import { candidate } from './ai-test-helpers';
import type { ReviewContext } from './ai-state-builder';
import { AiError, type AiErrorCode, type JevPort, type JevResult, type LlmPort, type LlmResult } from './ai-types';

const ctx: ReviewContext = { regime: 'bull', regimeFacts: [], h1: [], h4: [], openPositions: [] };
const run = { env: 'demo' as const, cycleId: 'c1' };
const NOW = Date.UTC(2026, 11, 2, 10, 0, 0);

const jevOk: JevResult = { setupQuality: 3.2, contradiction: 0.1, model: 'jev-1.14.0', inputTokens: 1000, latencyMs: 80 };
const llmOk = (verdict: LlmResult['verdict']): LlmResult => ({ verdict, confidence: 0.8, reasons: ['reason one'], keyRisk: 'risk', model: 'claude-sonnet-5-5', inputTokens: 2000, outputTokens: 100, latencyMs: 900 });

function setup(opts: { jev?: JevPort | null; llm?: LlmPort | null; config?: Partial<AiGateConfig> } = {}) {
  const store = new AiReviewStore(openDatabase(':memory:'));
  const calls = { jev: 0, llm: 0 };
  const jev: JevPort | null = opts.jev === undefined ? { review: async () => (calls.jev++, jevOk) } : opts.jev;
  const llm: LlmPort | null = opts.llm === undefined ? { review: async () => (calls.llm++, llmOk('approve')) } : opts.llm;
  const config: AiGateConfig = { mode: 'jev+llm', llmModel: 'claude-sonnet-5-5', maxLlmCallsPerDay: 100, maxUsdPerDay: 3, ...defaultGateThresholds, ...opts.config };
  return { store, calls, gate: new AiGate({ store, config, jev, llm, now: () => NOW }) };
}
const failing = (code: AiErrorCode, count?: { n: number }): JevPort & LlmPort => ({
  review: async () => {
    if (count) count.n++;
    throw new AiError(code, `${code} happened`);
  },
});

describe('AiGate', () => {
  let eth: ReturnType<typeof candidate>;
  beforeEach(() => {
    eth = candidate();
  });

  it('approves when Jev and the LLM agree, and records both stages with cost', async () => {
    const { gate, store } = setup();
    const out = (await gate.review(run, [eth], () => ctx))!;
    expect(out.reviews).toEqual([{ instId: eth.instId, direction: 'long', decision: 'approve', sizeMultiplier: 1, stage: 'llm', reasonCode: 'LLM_APPROVE' }]);
    expect(out.events.map((e) => [e.stage, e.outcome, e.reasonCode])).toEqual([['jev', 'pass', 'JEV_OK'], ['llm', 'pass', 'LLM_APPROVE']]);
    expect(out.events[1]!.metrics).toMatchObject({ verdict: 'approve', latencyMs: 900, inputTokens: 2000, cached: false });
    const [saved] = store.recent('demo', undefined, 10);
    expect(saved!.costUsd).toBeCloseTo((1000 * 0.042) / 1e6 + (2000 * 2 + 100 * 10) / 1e6, 10);
    expect(saved!.llmPrompt).toContain(eth.instId);
  });

  it('halves the size on reduce and rejects on veto', async () => {
    const reduce = setup({ llm: { review: async () => llmOk('reduce') } });
    expect((await reduce.gate.review(run, [eth], () => ctx))!.reviews[0]).toMatchObject({ decision: 'reduce', sizeMultiplier: 0.5 });
    const veto = setup({ llm: { review: async () => llmOk('veto') } });
    const out = (await veto.gate.review(run, [eth], () => ctx))!;
    expect(out.reviews[0]).toMatchObject({ decision: 'reject', sizeMultiplier: 0, reasonCode: 'LLM_VETO' });
    expect(out.events.at(-1)).toMatchObject({ stage: 'llm', outcome: 'reject', reasonCode: 'LLM_VETO' });
  });

  it.each([
    ['low setup quality', { ...jevOk, setupQuality: 2.0 }],
    ['a likely contradiction', { ...jevOk, contradiction: 0.4 }],
  ])('rejects at the Jev stage on %s without calling the LLM', async (_n, result) => {
    const { gate, calls } = setup({ jev: { review: async () => result } });
    const out = (await gate.review(run, [eth], () => ctx))!;
    expect(out.reviews[0]).toMatchObject({ decision: 'reject', stage: 'jev', reasonCode: 'JEV_REJECT' });
    expect(out.events).toHaveLength(1);
    expect(calls.llm).toBe(0);
  });

  it.each(['AI_TIMEOUT', 'AI_AUTH_ERROR', 'AI_RATE_LIMITED', 'AI_BAD_RESPONSE', 'AI_ERROR'] as const)('fails closed on a Jev %s with its own reason code and no LLM call', async (code) => {
    const { gate, calls } = setup({ jev: failing(code) });
    const out = (await gate.review(run, [eth], () => ctx))!;
    expect(out.reviews[0]).toMatchObject({ decision: 'reject', sizeMultiplier: 0, stage: 'jev', reasonCode: code });
    expect(out.events).toEqual([expect.objectContaining({ stage: 'jev', outcome: 'reject', reasonCode: code, reasonText: `${code} happened` })]);
    expect(calls.llm).toBe(0);
  });

  it.each(['AI_TIMEOUT', 'AI_AUTH_ERROR', 'AI_RATE_LIMITED', 'AI_BAD_RESPONSE', 'AI_ERROR'] as const)('fails closed on an LLM %s with its own reason code', async (code) => {
    const { gate } = setup({ llm: failing(code) });
    const out = (await gate.review(run, [eth], () => ctx))!;
    expect(out.reviews[0]).toMatchObject({ decision: 'reject', sizeMultiplier: 0, stage: 'llm', reasonCode: code });
    expect(out.events.map((e) => [e.stage, e.outcome, e.reasonCode])).toEqual([['jev', 'pass', 'JEV_OK'], ['llm', 'reject', code]]);
  });

  it('turns an unexpected exception into AI_ERROR instead of throwing', async () => {
    const { gate } = setup({ jev: { review: async () => Promise.reject(new Error('socket hang up')) } });
    expect((await gate.review(run, [eth], () => ctx))!.reviews[0]).toMatchObject({ decision: 'reject', reasonCode: 'AI_ERROR' });
  });

  it('rejects with AI_NOT_CONFIGURED when a key is missing', async () => {
    const noJev = setup({ jev: null });
    expect((await noJev.gate.review(run, [eth], () => ctx))!.reviews[0]).toMatchObject({ decision: 'reject', stage: 'jev', reasonCode: 'AI_NOT_CONFIGURED' });
    const noLlm = setup({ llm: null });
    expect((await noLlm.gate.review(run, [eth], () => ctx))!.reviews[0]).toMatchObject({ decision: 'reject', stage: 'llm', reasonCode: 'AI_NOT_CONFIGURED' });
  });

  it('stops calling the LLM once the daily call budget is used, with AI_BUDGET_EXHAUSTED', async () => {
    const { gate, calls } = setup({ config: { maxLlmCallsPerDay: 1 } });
    const btc = candidate({ instId: 'BTC-USDT-SWAP' });
    const out = (await gate.review(run, [eth, btc], () => ctx))!;
    expect(out.reviews.map((r) => r.reasonCode)).toEqual(['LLM_APPROVE', 'AI_BUDGET_EXHAUSTED']);
    expect(calls.llm).toBe(1);
  });

  it('stops on the daily USD budget too', async () => {
    const { gate, calls, store } = setup({ config: { maxUsdPerDay: 0.008 } });
    await gate.review(run, [eth], () => ctx); // costs about $0.005
    expect(store.usage('demo', 0).usd).toBeGreaterThan(0);
    const out = (await gate.review({ ...run, cycleId: 'c2' }, [candidate({ instId: 'SOL-USDT-SWAP' })], () => ctx))!;
    expect(out.reviews[0]!.reasonCode).toBe('LLM_APPROVE'); // $0.005 spent < $0.008: still under budget
    const third = (await gate.review({ ...run, cycleId: 'c3' }, [candidate({ instId: 'XRP-USDT-SWAP' })], () => ctx))!;
    expect(third.reviews[0]).toMatchObject({ decision: 'reject', reasonCode: 'AI_BUDGET_EXHAUSTED' });
    expect(calls.llm).toBe(2);
  });

  it('does not pay twice for the same signal candle, but does retry after a failure', async () => {
    const { gate, calls } = setup();
    const first = (await gate.review(run, [eth], () => ctx))!;
    const second = (await gate.review({ ...run, cycleId: 'c2' }, [eth], () => ctx))!;
    expect(calls).toEqual({ jev: 1, llm: 1 });
    expect(second.reviews).toEqual(first.reviews);
    expect(second.events.every((e) => e.metrics.cached === true)).toBe(true);
    await gate.review({ ...run, cycleId: 'c3' }, [{ ...eth, candleTs: eth.candleTs + 3_600_000 }], () => ctx);
    expect(calls).toEqual({ jev: 2, llm: 2 });

    const count = { n: 0 };
    const flaky = setup({ jev: failing('AI_TIMEOUT', count) });
    await flaky.gate.review(run, [eth], () => ctx);
    await flaky.gate.review({ ...run, cycleId: 'c2' }, [eth], () => ctx);
    expect(count.n).toBe(2);
  });

  it('skips the LLM in jev mode and does nothing when off', async () => {
    const jevOnly = setup({ config: { mode: 'jev' } });
    expect((await jevOnly.gate.review(run, [eth], () => ctx))!.reviews[0]).toMatchObject({ decision: 'approve', stage: 'jev', reasonCode: 'JEV_OK' });
    expect(jevOnly.calls.llm).toBe(0);
    const off = setup({ config: { mode: 'off' } });
    expect(await off.gate.review(run, [eth], () => ctx)).toBeNull();
    expect(off.calls).toEqual({ jev: 0, llm: 0 });
  });

  it('reviews candidates independently: one failure does not block the others', async () => {
    let n = 0;
    const { gate } = setup({ jev: { review: async () => (++n === 1 ? Promise.reject(new AiError('AI_TIMEOUT', 'slow')) : jevOk) } });
    const out = (await gate.review(run, [eth, candidate({ instId: 'BTC-USDT-SWAP' })], () => ctx))!;
    expect(out.reviews.map((r) => r.decision)).toEqual(['reject', 'approve']);
  });
});
