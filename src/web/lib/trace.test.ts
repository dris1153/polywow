import { describe, expect, it } from 'vitest';
import { check, type DecisionEvent } from '../../shared/decision-types';
import { buildTrace, checkOf, fmtCheck } from './trace';

let n = 0;
const ev = (instId: string, stage: DecisionEvent['stage'], outcome: DecisionEvent['outcome'], reasonCode: DecisionEvent['reasonCode'], metrics: DecisionEvent['metrics'] = {}): DecisionEvent => ({
  id: `e${n++}`, cycleId: 'c', env: 'demo', ts: 1000 + n, stage, instId, outcome, reasonCode, reasonText: reasonCode.toLowerCase(), metrics,
});

describe('buildTrace', () => {
  const events = [
    ev('A', 'universe', 'pass', 'UNIVERSE_OK'),
    ev('A', 'liquidity', 'reject', 'LOW_VOLUME', check(4_100_000, 5_000_000, 'min', 'usd')),
    ev('B', 'universe', 'pass', 'UNIVERSE_OK'),
    ev('B', 'liquidity', 'pass', 'LIQUID', check(24_000_000, 5_000_000, 'min', 'usd')),
    ev('B', 'regime', 'pass', 'REGIME_OK'),
    ev('B', 'setup', 'pass', 'SETUP_FOUND', { direction: 'short' }),
    ev('B', 'filter', 'reject', 'FUNDING_CROWDED', { fundingPct: 0.07 }), // an event written before thresholds existed
    ev('B', 'manage', 'info', 'BE_MOVED'),
  ];

  it('lists every funnel stage, marks the first failure and leaves later stages pending', () => {
    const t = buildTrace(events, 'A');
    expect(t.stoppedAt).toBe('liquidity');
    expect(t.steps.map((s) => s.status)).toEqual(['pass', 'reject', ...Array(8).fill('pending')]);
    expect(t.steps[1]).toMatchObject({ reasonCode: 'LOW_VOLUME', tone: 'reject', check: { value: 4_100_000, threshold: 5_000_000, kind: 'min', unit: 'usd', ok: false } });
  });

  it('keeps passing checks with their margin and falls back to text without a recorded check', () => {
    const t = buildTrace(events, 'B');
    expect(t.stoppedAt).toBe('filter');
    expect(t.steps[1]!.check).toMatchObject({ value: 24_000_000, ok: true });
    expect(t.steps[4]).toMatchObject({ stage: 'filter', status: 'reject', check: null, reasonText: 'funding_crowded' });
  });

  it('returns an all-pending trace for an unknown pair', () => {
    const t = buildTrace(events, 'ZZZ');
    expect(t.stoppedAt).toBeNull();
    expect(t.steps.every((s) => s.status === 'pending')).toBe(true);
  });
});

describe('checkOf and fmtCheck', () => {
  it('needs all four fields and understands max checks', () => {
    expect(checkOf({ value: 1, threshold: 2 })).toBeNull();
    expect(checkOf({ value: 1, threshold: 2, kind: 'max', unit: 'pct' })).toMatchObject({ ok: true });
    expect(checkOf({ value: 3, threshold: 2, kind: 'max', unit: 'pct' })).toMatchObject({ ok: false });
    expect(checkOf({ value: 3, threshold: 2, kind: 'max', unit: 'furlong' })).toBeNull();
  });

  it('formats each unit', () => {
    expect([fmtCheck('usd', 4_100_000), fmtCheck('usd', 950), fmtCheck('pct', 0.0712), fmtCheck('atr', 3.456), fmtCheck('days', 5), fmtCheck('rank', 92), fmtCheck('score', 56.4)]).toEqual(['$4.1M', '$950', '0.071%', '3.46 ATR', '5 d', '#92', '56']);
  });
});
