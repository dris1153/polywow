import type { Direction, ReasonCode } from '../../shared/decision-types';

export type AiMode = 'off' | 'jev' | 'jev+llm';

/** Failure of an AI stage. The code becomes the reason code of the reject event, so every failure mode is visible on its own. */
export type AiErrorCode = Extract<ReasonCode, 'AI_NOT_CONFIGURED' | 'AI_TIMEOUT' | 'AI_AUTH_ERROR' | 'AI_RATE_LIMITED' | 'AI_BAD_RESPONSE' | 'AI_ERROR'>;

export class AiError extends Error {
  constructor(readonly code: AiErrorCode, message: string) {
    super(message);
  }
}

export interface JevResult {
  /** Expected score on the 0-4 rubric. */
  setupQuality: number;
  /** Probability that the facts contradict the trade. */
  contradiction: number;
  model: string;
  inputTokens: number;
  latencyMs: number;
}

export interface JevPort {
  review(state: object, direction: Direction): Promise<JevResult>;
}

export type LlmVerdictKind = 'approve' | 'veto' | 'reduce';

export interface LlmResult {
  verdict: LlmVerdictKind;
  confidence: number;
  reasons: string[];
  keyRisk: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

export interface LlmPort {
  review(system: string, user: string): Promise<LlmResult>;
}

/** USD per million tokens (Anthropic list prices, prompts up to 100K tokens). Unknown models are refused at config time. */
export const LLM_PRICES: Record<string, { input: number; output: number }> = {
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-opus-5-5': { input: 4, output: 20 },
};

/** Jev bills input tokens only; output is free. */
export const JEV_USD_PER_MTOK = 0.042;
