import type { Direction } from '../../shared/decision-types';
import { AiError, type JevPort, type JevResult } from './ai-types';

const URL = 'https://api.typesafe.ai/v1/systemone';
/** Pinned: `jev-latest` can change what a score means between runs. */
export const JEV_MODEL = 'jev-1.14.0';
const RETRYABLE = new Set([429, 529]);

export interface JevClientOptions {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  backoffMs?: number;
}

export function jevQuestions(direction: Direction) {
  return {
    setup_quality: {
      type: 'score',
      instructions: `How well do the facts support entering a ${direction} trade now?`,
      criteria: [
        `The facts contradict a ${direction} trade`,
        'The facts are mostly unfavourable',
        'The facts are mixed or neutral',
        'The facts are mostly favourable',
        `Textbook ${direction} setup, all facts aligned`,
      ],
    },
    contradiction: {
      type: 'noul',
      instructions: `Do the facts contain a signal that contradicts a ${direction} trade?`,
    },
  };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One real call per candidate; never throws anything but AiError so the gate can fail closed with a precise reason. */
export function createJevClient(apiKey: string, { fetchFn = fetch, timeoutMs = 3000, backoffMs = 500 }: JevClientOptions = {}): JevPort {
  async function post(body: string): Promise<Response> {
    try {
      return await fetchFn(URL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` }, body, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new AiError(timedOut ? 'AI_TIMEOUT' : 'AI_ERROR', `Jev request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    async review(state, direction): Promise<JevResult> {
      const started = Date.now();
      const body = JSON.stringify({ model: JEV_MODEL, state, questions: jevQuestions(direction) });
      let res = await post(body);
      if (RETRYABLE.has(res.status) || res.status >= 500) {
        await new Promise((r) => setTimeout(r, backoffMs));
        res = await post(body);
      }
      if (res.status === 401 || res.status === 403) throw new AiError('AI_AUTH_ERROR', `Jev rejected the API key (${res.status})`);
      if (res.status === 429) throw new AiError('AI_RATE_LIMITED', 'Jev rate limit still exceeded after one retry');
      if (!res.ok) throw new AiError(res.status >= 500 ? 'AI_ERROR' : 'AI_BAD_RESPONSE', `Jev returned HTTP ${res.status}`);

      const json = (await res.json().catch(() => null)) as { model?: unknown; answers?: Record<string, { score?: unknown; noul?: unknown }>; usage?: { input_tokens?: unknown } } | null;
      const setupQuality = num(json?.answers?.setup_quality?.score);
      const contradiction = num(json?.answers?.contradiction?.noul);
      if (setupQuality === null || contradiction === null || contradiction < 0 || contradiction > 1) throw new AiError('AI_BAD_RESPONSE', 'Jev response is missing the expected answers');
      return { setupQuality, contradiction, model: typeof json?.model === 'string' ? json.model : JEV_MODEL, inputTokens: num(json?.usage?.input_tokens) ?? 0, latencyMs: Date.now() - started };
    },
  };
}
