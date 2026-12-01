import { describe, expect, it } from 'vitest';
import { checkEntryAllowed, evaluateHalt } from './portfolio-limits';

const limits = { maxPositions: 3, dailyLossPct: 3, drawdownPct: 10 };

describe('evaluateHalt', () => {
  it('does not halt when equity is unknown or losses are within limits', () => {
    expect(evaluateHalt({ openInstIds: [] }, limits)).toBeNull();
    expect(evaluateHalt({ openInstIds: [], equity: 98, dayStartEquity: 100, peakEquity: 100 }, limits)).toBeNull();
  });

  it('halts at the daily loss limit (inclusive)', () => {
    expect(evaluateHalt({ openInstIds: [], equity: 97, dayStartEquity: 100 }, limits)).toMatch(/Daily loss 3\.00%/);
  });

  it('halts at the drawdown limit from peak', () => {
    expect(evaluateHalt({ openInstIds: [], equity: 90, dayStartEquity: 90, peakEquity: 100 }, limits)).toMatch(/Drawdown 10\.00%/);
  });
});

describe('checkEntryAllowed', () => {
  it('allows an entry with room in the portfolio', () => {
    expect(checkEntryAllowed({ openInstIds: ['A'] }, 'B', limits)).toEqual({ ok: true });
  });

  it('blocks a second position on the same instrument and a full portfolio', () => {
    expect(checkEntryAllowed({ openInstIds: ['A'] }, 'A', limits)).toMatchObject({ ok: false, reasonCode: 'HAS_POSITION' });
    expect(checkEntryAllowed({ openInstIds: ['A', 'B', 'C'] }, 'D', limits)).toMatchObject({ ok: false, reasonCode: 'PORTFOLIO_FULL' });
  });

  it('halt takes precedence over everything else', () => {
    expect(checkEntryAllowed({ openInstIds: ['A'], equity: 90, dayStartEquity: 100 }, 'A', limits)).toMatchObject({ reasonCode: 'TRADING_HALTED' });
  });
});
