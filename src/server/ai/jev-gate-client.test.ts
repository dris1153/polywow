import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AiError } from './ai-types';
import { createJevClient, JEV_MODEL } from './jev-gate-client';

const answers = { model: JEV_MODEL, answers: { setup_quality: { type: 'score', score: 3.1, confidence: 0.8 }, contradiction: { type: 'noul', noul: 0.12 } }, usage: { input_tokens: 220, output_tokens: 9 } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function client(responses: (Response | Error)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift()!;
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  return { calls, jev: createJevClient('key-123', { fetchFn, backoffMs: 0 }) };
}

const failure = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as AiError;

describe('createJevClient', () => {
  it('sends the pinned model, one question per judgment and a bearer key, and parses the answers', async () => {
    const { calls, jev } = client([json(answers)]);
    const r = await jev.review({ facts: ['a'] }, 'short');
    expect(r).toMatchObject({ setupQuality: 3.1, contradiction: 0.12, inputTokens: 220, model: JEV_MODEL });
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(calls[0]!.url).toBe('https://api.typesafe.ai/v1/systemone');
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer key-123');
    expect(body.model).toBe(JEV_MODEL);
    expect(body.state).toEqual({ facts: ['a'] });
    expect(Object.keys(body.questions)).toEqual(['setup_quality', 'contradiction']);
    expect(body.questions.setup_quality.criteria).toHaveLength(5);
    expect(body.questions.contradiction.instructions).toContain('short trade');
  });

  it('parses a response recorded from the real API (catches shape drift)', async () => {
    const real = JSON.parse(readFileSync(new URL('./fixtures/jev-systemone-response.json', import.meta.url), 'utf8'));
    const r = await client([json(real)]).jev.review({}, 'short');
    expect(r).toMatchObject({ setupQuality: real.answers.setup_quality.score, contradiction: real.answers.contradiction.noul, inputTokens: real.usage.input_tokens, model: JEV_MODEL });
  });

  it('retries once on a 503 and then succeeds', async () => {
    const { calls, jev } = client([json({}, 503), json(answers)]);
    await expect(jev.review({}, 'long')).resolves.toMatchObject({ setupQuality: 3.1 });
    expect(calls).toHaveLength(2);
  });

  it('fails with AI_RATE_LIMITED when the retry is still rate limited', async () => {
    const { calls, jev } = client([json({}, 429), json({}, 429)]);
    expect((await failure(jev.review({}, 'long'))).code).toBe('AI_RATE_LIMITED');
    expect(calls).toHaveLength(2);
  });

  it('fails with AI_AUTH_ERROR on 401 without retrying', async () => {
    const { calls, jev } = client([json({}, 401)]);
    expect((await failure(jev.review({}, 'long'))).code).toBe('AI_AUTH_ERROR');
    expect(calls).toHaveLength(1);
  });

  it('fails with AI_TIMEOUT when the request times out', async () => {
    const { jev } = client([new DOMException('timed out', 'TimeoutError')]);
    expect((await failure(jev.review({}, 'long'))).code).toBe('AI_TIMEOUT');
  });

  it('fails with AI_ERROR on a network failure', async () => {
    const { jev } = client([new TypeError('fetch failed')]);
    expect((await failure(jev.review({}, 'long'))).code).toBe('AI_ERROR');
  });

  it.each([
    ['missing answers', { model: 'm', answers: {}, usage: {} }],
    ['probability out of range', { ...answers, answers: { ...answers.answers, contradiction: { type: 'noul', noul: 1.5 } } }],
  ])('fails with AI_BAD_RESPONSE on %s', async (_name, body) => {
    const { jev } = client([json(body)]);
    expect((await failure(jev.review({}, 'long'))).code).toBe('AI_BAD_RESPONSE');
  });

  it('fails with AI_BAD_RESPONSE when the body is not JSON', async () => {
    const { jev } = client([new Response('<html>', { status: 200 })]);
    expect((await failure(jev.review({}, 'long'))).code).toBe('AI_BAD_RESPONSE');
  });
});
