import Anthropic from '@anthropic-ai/sdk';
import { AiError, type LlmPort, type LlmResult, type LlmVerdictKind } from './ai-types';

const TIMEOUT_MS = 30_000;
const VERDICTS: readonly LlmVerdictKind[] = ['approve', 'veto', 'reduce'];

const SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: VERDICTS },
    confidence: { type: 'number' },
    reasons: { type: 'array', items: { type: 'string' } },
    key_risk: { type: 'string' },
  },
  required: ['verdict', 'confidence', 'reasons', 'key_risk'],
  additionalProperties: false,
};

/** The slice of the SDK this client uses, so tests can supply their own. */
export interface MessagesApi {
  messages: { create(params: Anthropic.MessageCreateParamsNonStreaming, options?: { timeout?: number; maxRetries?: number }): Promise<Anthropic.Message> };
}

/** Throws AiError with the reason the gate records; any invalid or refused answer is a failure, never a default verdict. */
export function parseVerdict(text: string): Pick<LlmResult, 'verdict' | 'confidence' | 'reasons' | 'keyRisk'> {
  let raw: { verdict?: unknown; confidence?: unknown; reasons?: unknown; key_risk?: unknown };
  try {
    raw = JSON.parse(text);
  } catch {
    throw new AiError('AI_BAD_RESPONSE', 'LLM answer is not valid JSON');
  }
  const { verdict, confidence, reasons, key_risk: keyRisk } = raw ?? {};
  if (!VERDICTS.includes(verdict as LlmVerdictKind) || typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1) || !Array.isArray(reasons) || !reasons.every((r) => typeof r === 'string') || typeof keyRisk !== 'string') {
    throw new AiError('AI_BAD_RESPONSE', 'LLM answer does not match the verdict schema');
  }
  return { verdict: verdict as LlmVerdictKind, confidence, reasons: reasons as string[], keyRisk };
}

export function createLlmClient(model: string, api: MessagesApi): LlmPort {
  return {
    async review(system, user): Promise<LlmResult> {
      const started = Date.now();
      let res: Anthropic.Message;
      try {
        // One retry (SDK backoff) on 429/5xx. No thinking param: the model reasons adaptively; low effort keeps a review cheap and fast.
        res = await api.messages.create(
          { model, max_tokens: 4000, system, messages: [{ role: 'user', content: user }], output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } } },
          { timeout: TIMEOUT_MS, maxRetries: 1 },
        );
      } catch (err) {
        if (err instanceof Anthropic.APIConnectionTimeoutError) throw new AiError('AI_TIMEOUT', 'LLM request timed out');
        if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) throw new AiError('AI_AUTH_ERROR', `LLM rejected the API key (${err.status})`);
        if (err instanceof Anthropic.RateLimitError) throw new AiError('AI_RATE_LIMITED', 'LLM rate limit exceeded after one retry');
        throw new AiError('AI_ERROR', `LLM request failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (res.stop_reason === 'refusal') throw new AiError('AI_BAD_RESPONSE', 'LLM refused to answer');
      if (res.stop_reason === 'max_tokens') throw new AiError('AI_BAD_RESPONSE', 'LLM answer was cut off');
      const text = res.content.find((b): b is Anthropic.TextBlock => b.type === 'text')?.text ?? '';
      return { ...parseVerdict(text), model: res.model, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens, latencyMs: Date.now() - started };
    },
  };
}

export const createAnthropicApi = (apiKey: string): MessagesApi => new Anthropic({ apiKey });
