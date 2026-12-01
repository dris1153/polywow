import type { AiReview, Candidate, DecisionEvent, ReasonCode } from '../../shared/decision-types';
import { AiReviewStore, type ReviewRecord, type StoredReview } from '../db/ai-review-store';
import { jevState, llmUserPrompt, LLM_SYSTEM_PROMPT, type ReviewContext } from './ai-state-builder';
import { AiError, JEV_USD_PER_MTOK, LLM_PRICES, type AiMode, type JevPort, type JevResult, type LlmPort } from './ai-types';

const DAY_MS = 86_400_000;
const REDUCE_FACTOR = 0.5;

export interface AiGateConfig {
  mode: AiMode;
  llmModel: string;
  minSetupQuality: number;
  maxContradiction: number;
  maxLlmCallsPerDay: number;
  maxUsdPerDay: number;
}

export const defaultGateThresholds = { minSetupQuality: 2.5, maxContradiction: 0.4 };

export interface AiGateDeps {
  config: AiGateConfig;
  /** null = key missing: every candidate is then rejected with AI_NOT_CONFIGURED (fail closed), the app still runs. */
  jev: JevPort | null;
  llm: LlmPort | null;
  store: AiReviewStore;
  now?: () => number;
}

/** One scan cycle: which environment it ran on and its id. */
interface Run {
  env: 'demo' | 'live';
  cycleId: string;
}

interface Slot {
  candidate: Candidate;
  record?: ReviewRecord | StoredReview;
  cached: boolean;
  jev?: JevResult;
}

/**
 * Two-step review of ranked candidates: Jev screens all of them in parallel, the LLM then reviews the survivors one by one.
 * It can only approve, reduce or veto; any failure, timeout or exhausted budget is a rejection with its own reason code.
 */
export class AiGate {
  private seq = 0;

  constructor(private readonly deps: AiGateDeps) {}

  async review(run: Run, candidates: Candidate[], ctxFor: (c: Candidate) => ReviewContext): Promise<{ reviews: AiReview[]; events: DecisionEvent[] } | null> {
    const { config, store } = this.deps;
    if (config.mode === 'off') return null;

    const slots: Slot[] = await Promise.all(
      candidates.map(async (candidate): Promise<Slot> => {
        const hit = store.cached(run.env, config.mode, candidate.instId, candidate.candleTs, candidate.direction);
        if (hit) return { candidate, record: hit, cached: true };
        return { candidate, cached: false, ...(await this.screen(run, candidate, ctxFor(candidate))) };
      }),
    );

    for (const slot of slots) if (slot.record && !slot.cached) store.save(slot.record); // decided by the Jev stage
    // Sequential, and saved one by one: the budget check of the next candidate must see this call.
    for (const slot of slots) {
      if (slot.record) continue;
      slot.record = await this.llmStep(run, slot, ctxFor(slot.candidate));
      store.save(slot.record);
    }

    return { reviews: slots.map((s) => toReview(s.record!)), events: slots.flatMap((s) => this.eventsFor(run.cycleId, s.record!, s.cached)) };
  }

  private base({ env, cycleId }: Run, candidate: Candidate): ReviewRecord {
    const { config } = this.deps;
    return { env, cycleId, candidate, mode: config.mode, createdAt: this.now(), outcome: 'error', stage: 'jev', reasonCode: 'AI_ERROR', sizeMultiplier: 0, jev: null, llmCalled: false, llmPrompt: null, llm: null, costUsd: 0, note: null };
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** Jev stage. Returns a final record when the candidate is decided here (rejected or, in jev-only mode, approved). */
  private async screen(run: Run, candidate: Candidate, ctx: ReviewContext): Promise<Pick<Slot, 'record' | 'jev'>> {
    const { jev: client, config } = this.deps;
    const rec = this.base(run, candidate);
    const fail = (code: ReasonCode, note: string, extra: Partial<ReviewRecord> = {}): ReviewRecord => ({ ...rec, ...extra, outcome: 'error', reasonCode: code, note });
    if (!client) return { record: fail('AI_NOT_CONFIGURED', 'TYPESAFE_API_KEY is not set') };

    let jev: JevResult;
    try {
      jev = await client.review(jevState(candidate, ctx), candidate.direction);
    } catch (err) {
      const e = err instanceof AiError ? err : new AiError('AI_ERROR', err instanceof Error ? err.message : String(err));
      return { record: fail(e.code, e.message) };
    }
    const withJev = { ...rec, jev, costUsd: (jev.inputTokens * JEV_USD_PER_MTOK) / 1e6 };
    const lowQuality = jev.setupQuality < config.minSetupQuality;
    const contradicted = jev.contradiction >= config.maxContradiction;
    if (lowQuality || contradicted) {
      const note = lowQuality ? `Setup quality ${jev.setupQuality.toFixed(2)} is below ${config.minSetupQuality}` : `Contradiction probability ${jev.contradiction.toFixed(2)} is at or above ${config.maxContradiction}`;
      return { record: { ...withJev, stage: 'jev', outcome: 'jev_reject', reasonCode: 'JEV_REJECT', note } };
    }
    if (config.mode === 'jev') return { record: { ...withJev, outcome: 'approve', reasonCode: 'JEV_OK', sizeMultiplier: 1 } };
    return { jev };
  }

  private async llmStep(run: Run, slot: Slot, ctx: ReviewContext): Promise<ReviewRecord> {
    const { llm, config, store } = this.deps;
    const jev = slot.jev!;
    const rec: ReviewRecord = { ...this.base(run, slot.candidate), stage: 'llm', jev, costUsd: (jev.inputTokens * JEV_USD_PER_MTOK) / 1e6 };
    const fail = (code: ReasonCode, note: string, extra: Partial<ReviewRecord> = {}): ReviewRecord => ({ ...rec, ...extra, outcome: code === 'AI_BUDGET_EXHAUSTED' ? 'budget' : 'error', reasonCode: code, note });
    if (!llm) return fail('AI_NOT_CONFIGURED', 'ANTHROPIC_API_KEY is not set');

    const used = store.usage(run.env, Math.floor(this.now() / DAY_MS) * DAY_MS);
    if (used.calls >= config.maxLlmCallsPerDay || used.usd >= config.maxUsdPerDay) {
      return fail('AI_BUDGET_EXHAUSTED', `Daily AI budget used: ${used.calls}/${config.maxLlmCallsPerDay} LLM calls, $${used.usd.toFixed(3)}/$${config.maxUsdPerDay}`);
    }
    const prompt = llmUserPrompt(slot.candidate, jev, ctx);
    try {
      const out = await llm.review(LLM_SYSTEM_PROMPT, prompt);
      const price = LLM_PRICES[config.llmModel] ?? { input: 0, output: 0 };
      const costUsd = rec.costUsd + (out.inputTokens * price.input + out.outputTokens * price.output) / 1e6;
      const outcome = out.verdict === 'approve' ? 'approve' : out.verdict === 'reduce' ? 'reduce' : 'veto';
      const reasonCode = out.verdict === 'approve' ? 'LLM_APPROVE' : out.verdict === 'reduce' ? 'LLM_REDUCE' : 'LLM_VETO';
      return { ...rec, llmCalled: true, llmPrompt: prompt, llm: out, costUsd, outcome, reasonCode, sizeMultiplier: out.verdict === 'approve' ? 1 : out.verdict === 'reduce' ? REDUCE_FACTOR : 0 };
    } catch (err) {
      const e = err instanceof AiError ? err : new AiError('AI_ERROR', err instanceof Error ? err.message : String(err));
      return fail(e.code, e.message, { llmCalled: true, llmPrompt: prompt }); // the attempt may still have been billed
    }
  }

  private eventsFor(cycleId: string, r: ReviewRecord | StoredReview, cached: boolean): DecisionEvent[] {
    const { config } = this.deps;
    const ev = (stage: 'jev' | 'llm', outcome: 'pass' | 'reject', reasonCode: ReasonCode, reasonText: string, metrics: DecisionEvent['metrics']): DecisionEvent => ({
      id: `${cycleId}-ai${String(this.seq++).padStart(4, '0')}`, cycleId, env: r.env, ts: this.now(), stage, instId: r.candidate.instId, outcome, reasonCode, reasonText, metrics: { ...metrics, cached },
    });
    if (!r.jev) return [ev('jev', 'reject', r.reasonCode, r.note ?? '', { error: true })]; // the Jev call itself failed

    const jevPassed = r.reasonCode !== 'JEV_REJECT';
    const out = [
      ev('jev', jevPassed ? 'pass' : 'reject', jevPassed ? 'JEV_OK' : 'JEV_REJECT', jevPassed ? `Setup quality ${r.jev.setupQuality.toFixed(2)}/4, contradiction ${r.jev.contradiction.toFixed(2)}` : r.note ?? '', {
        setupQuality: r.jev.setupQuality, contradiction: r.jev.contradiction, model: r.jev.model, latencyMs: r.jev.latencyMs, minSetupQuality: config.minSetupQuality, maxContradiction: config.maxContradiction,
      }),
    ];
    if (r.stage === 'llm') {
      out.push(
        r.llm
          ? ev('llm', r.outcome === 'veto' ? 'reject' : 'pass', r.reasonCode, r.llm.reasons.join(' ') || r.llm.keyRisk, {
              verdict: r.llm.verdict, confidence: r.llm.confidence, keyRisk: r.llm.keyRisk, model: r.llm.model, latencyMs: r.llm.latencyMs, inputTokens: r.llm.inputTokens, outputTokens: r.llm.outputTokens, costUsd: Number(r.costUsd.toFixed(6)),
            })
          : ev('llm', 'reject', r.reasonCode, r.note ?? '', { error: true }),
      );
    }
    return out;
  }
}

function toReview(r: ReviewRecord | StoredReview): AiReview {
  const decision = r.outcome === 'approve' || r.outcome === 'reduce' ? r.outcome : 'reject';
  return { instId: r.candidate.instId, direction: r.candidate.direction, decision, sizeMultiplier: decision === 'reject' ? 0 : r.sizeMultiplier, stage: r.stage, reasonCode: r.reasonCode };
}
