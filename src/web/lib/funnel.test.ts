import { describe, expect, it } from 'vitest';
import type { CycleSummary, DecisionEvent } from '../../shared/decision-types';
import { groupRejects, stageStats } from './funnel';

let n = 0;
const ev = (instId: string, stage: DecisionEvent['stage'], outcome: DecisionEvent['outcome'], reasonCode: DecisionEvent['reasonCode']): DecisionEvent => ({
  id: `e${n++}`, cycleId: 'c', env: 'demo', ts: 1000 + n, stage, instId, outcome, reasonCode, reasonText: '', metrics: {},
});

const events = [
  ev('A', 'liquidity', 'reject', 'LOW_VOLUME'), ev('B', 'liquidity', 'reject', 'LOW_VOLUME'), ev('C', 'liquidity', 'reject', 'WIDE_SPREAD'), ev('D', 'liquidity', 'pass', 'LIQUID'),
  ev('D', 'jev', 'pass', 'JEV_OK'), ev('E', 'jev', 'reject', 'JEV_REJECT'), ev('F', 'jev', 'reject', 'AI_TIMEOUT'),
];
const summary = { stageCounts: { liquidity: { in: 4, pass: 1 } } } as unknown as CycleSummary;

describe('funnel stage numbers', () => {
  it('reject groups of a scan stage add up to in minus pass of the cycle summary', () => {
    const stat = stageStats(summary, events).find((s) => s.stage === 'liquidity')!;
    const groups = groupRejects(events, 'liquidity');
    expect(groups.map((g) => [g.code, g.count])).toEqual([['LOW_VOLUME', 2], ['WIDE_SPREAD', 1]]);
    expect(groups.reduce((a, g) => a + g.count, 0)).toBe(stat.in - stat.pass);
  });

  it('counts AI stages from their events and keeps refusals amber', () => {
    const stat = stageStats(summary, events).find((s) => s.stage === 'jev')!;
    expect(stat).toMatchObject({ in: 3, pass: 1 });
    const groups = groupRejects(events, 'jev');
    expect(groups.reduce((a, g) => a + g.count, 0)).toBe(stat.in - stat.pass);
    expect(groups.every((g) => g.tone === 'veto')).toBe(true);
  });
});
