import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { AiError } from './ai-types';
import { createLlmClient, parseVerdict, type MessagesApi } from './llm-review-client';

const ok = { verdict: 'reduce', confidence: 0.7, reasons: ['Resistance 0.5% above entry'], key_risk: 'Nearby resistance' };
const message = (over: Record<string, unknown> = {}) =>
  ({ model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(ok) }], usage: { input_tokens: 3000, output_tokens: 150 }, ...over }) as unknown as Anthropic.Message;

function api(result: Anthropic.Message | Error) {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const stub: MessagesApi = {
    messages: {
      create: async (params) => {
        calls.push(params);
        if (result instanceof Error) throw result;
        return result;
      },
    },
  };
  return { calls, llm: createLlmClient('claude-sonnet-5-5', stub) };
}
const failure = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as AiError;

describe('parseVerdict', () => {
  it('accepts a valid answer', () => {
    expect(parseVerdict(JSON.stringify(ok))).toEqual({ verdict: 'reduce', confidence: 0.7, reasons: ['Resistance 0.5% above entry'], keyRisk: 'Nearby resistance' });
  });

  it.each([
    ['not json', 'nope'],
    ['unknown verdict', JSON.stringify({ ...ok, verdict: 'maybe' })],
    ['confidence above 1', JSON.stringify({ ...ok, confidence: 1.2 })],
    ['reasons not strings', JSON.stringify({ ...ok, reasons: [1] })],
    ['missing key_risk', JSON.stringify({ verdict: 'approve', confidence: 0.5, reasons: [] })],
    ['null', 'null'],
  ])('rejects %s', (_n, text) => {
    expect(() => parseVerdict(text)).toThrowError(AiError);
  });
});

describe('createLlmClient', () => {
  it('asks for a JSON schema answer at low effort and returns tokens and latency', async () => {
    const { calls, llm } = api(message());
    const r = await llm.review('sys', 'user');
    expect(r).toMatchObject({ verdict: 'reduce', inputTokens: 3000, outputTokens: 150, model: 'claude-sonnet-5-5' });
    expect(calls[0]).toMatchObject({ model: 'claude-sonnet-5-5', system: 'sys', messages: [{ role: 'user', content: 'user' }], output_config: { effort: 'low', format: { type: 'json_schema' } } });
  });

  it('maps API failures to their own codes', async () => {
    const h = new Headers();
    const cases: [Error, string][] = [
      [new Anthropic.APIConnectionTimeoutError(), 'AI_TIMEOUT'],
      [Anthropic.APIError.generate(401, {}, 'bad key', h) as Error, 'AI_AUTH_ERROR'],
      [Anthropic.APIError.generate(429, {}, 'slow down', h) as Error, 'AI_RATE_LIMITED'],
      [Anthropic.APIError.generate(500, {}, 'boom', h) as Error, 'AI_ERROR'],
    ];
    for (const [err, code] of cases) expect((await failure(api(err).llm.review('s', 'u'))).code).toBe(code);
  });

  it.each([
    ['a refusal', { stop_reason: 'refusal' }],
    ['a truncated answer', { stop_reason: 'max_tokens' }],
    ['invalid JSON', { content: [{ type: 'text', text: '{' }] }],
    ['no text block', { content: [] }],
  ])('fails closed on %s', async (_n, over) => {
    expect((await failure(api(message(over)).llm.review('s', 'u'))).code).toBe('AI_BAD_RESPONSE');
  });
});
