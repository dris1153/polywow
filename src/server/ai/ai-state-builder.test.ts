import { describe, expect, it } from 'vitest';
import { candle, HOUR } from '../strategy/candle-fixtures';
import { candidate } from './ai-test-helpers';
import { jevState, llmUserPrompt, type ReviewContext } from './ai-state-builder';

const bars = (n: number, step: number) => Array.from({ length: n }, (_, i) => candle(i * step, 100 + i, 101 + i, 99 + i, 100.5 + i, 5000));
const ctx = (over: Partial<ReviewContext> = {}): ReviewContext => ({ regime: 'bull', regimeFacts: ['BTC 4H uptrend'], h1: bars(100, HOUR), h4: bars(60, 4 * HOUR), openPositions: [], ...over });
const jev = { setupQuality: 3.2, contradiction: 0.1, model: 'jev-1.14.0', inputTokens: 100, latencyMs: 90 };

describe('jevState', () => {
  it('passes only short qualitative sentences', () => {
    expect(jevState(candidate(), ctx())).toEqual({ proposed_trade: 'long trend pullback', market: ['BTC 4H uptrend'], facts: candidate().facts });
  });
});

describe('llmUserPrompt', () => {
  it('contains the trade, facts, the Jev screen and exactly the last 48 1H and 30 4H candles', () => {
    const p = llmUserPrompt(candidate(), jev, ctx());
    expect(p).toContain('ETH-USDT-SWAP long trend pullback');
    expect(p).toContain('Entry 100, stop loss 98, take profit 104');
    expect(p).toContain('- Funding 0.010% per 8h');
    expect(p).toContain('setup quality 3.20 of 4, contradiction probability 0.10');
    expect(p.match(/^\d{4}-\d\d-\d\dT\d\dZ o/gm)).toHaveLength(48 + 30);
    expect(p).toContain('c199.5'); // the newest 1H bar (index 99) is included
    expect(p).not.toContain('c100.5 v'); // the oldest ones are cut
  });

  it('lists open positions, and says so when they could not be read', () => {
    expect(llmUserPrompt(candidate(), jev, ctx({ openPositions: [{ instId: 'BTC-USDT-SWAP', direction: 'short' }] }))).toContain('Open positions: BTC-USDT-SWAP short');
    expect(llmUserPrompt(candidate(), jev, ctx({ openPositions: [] }))).toContain('Open positions: none');
    expect(llmUserPrompt(candidate(), jev, ctx({ openPositions: null }))).toContain('Open positions: unavailable');
  });
});
