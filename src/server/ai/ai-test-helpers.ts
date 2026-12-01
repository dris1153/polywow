import type { Candidate } from '../../shared/decision-types';

// Shared by the AI gate tests. Not used by production code.
export const candidate = (over: Partial<Candidate> = {}): Candidate => ({
  instId: 'ETH-USDT-SWAP',
  direction: 'long',
  setup: 'trend_pullback',
  entry: 100,
  stopLoss: 98,
  takeProfit: 104,
  rr: 2,
  score: 70,
  scoreBreakdown: { trend: 30, momentum: 20 },
  facts: ['Price pulled back to the 1H EMA20 in a 4H uptrend', 'Funding 0.010% per 8h'],
  candleTs: 1_700_000_000_000,
  ...over,
});
