import { describe, expect, it } from 'vitest';
import type { DecisionEvent } from '../../shared/decision-types';
import { filterRows, pairRows } from './pairs';

let n = 0;
const ev = (instId: string | null, stage: DecisionEvent['stage'], outcome: DecisionEvent['outcome'], reasonCode: DecisionEvent['reasonCode'], metrics: DecisionEvent['metrics'] = {}): DecisionEvent => ({
  id: `e${String(n++).padStart(4, '0')}`, cycleId: 'c', env: 'demo', ts: 1000 + n, stage, instId, outcome, reasonCode, reasonText: reasonCode.toLowerCase(), metrics,
});

const events: DecisionEvent[] = [
  ev('OLD-USDT-SWAP', 'universe', 'reject', 'NEW_LISTING'),
  ev('FLAT-USDT-SWAP', 'universe', 'pass', 'UNIVERSE_OK'), ev('FLAT-USDT-SWAP', 'liquidity', 'pass', 'LIQUID'), ev('FLAT-USDT-SWAP', 'regime', 'pass', 'REGIME_OK'), ev('FLAT-USDT-SWAP', 'setup', 'reject', 'NO_SETUP'),
  ev('VETO-USDT-SWAP', 'universe', 'pass', 'UNIVERSE_OK'), ev('VETO-USDT-SWAP', 'setup', 'pass', 'SETUP_FOUND', { direction: 'short' }), ev('VETO-USDT-SWAP', 'rank', 'pass', 'RANKED', { score: 63 }),
  ev('VETO-USDT-SWAP', 'jev', 'pass', 'JEV_OK'), ev('VETO-USDT-SWAP', 'llm', 'reject', 'LLM_VETO'),
  ev('FILL-USDT-SWAP', 'setup', 'pass', 'SETUP_FOUND', { direction: 'long' }), ev('FILL-USDT-SWAP', 'rank', 'pass', 'RANKED', { score: 74 }),
  ev('FILL-USDT-SWAP', 'risk', 'pass', 'RISK_OK'), ev('FILL-USDT-SWAP', 'execution', 'pass', 'ORDER_PLACED'),
  ev(null, 'regime', 'info', 'REGIME_OK'), // cycle-level note: no pair
  ev('FILL-USDT-SWAP', 'manage', 'info', 'BE_MOVED'), // not part of the funnel
];

describe('pairRows', () => {
  const rows = pairRows(events);

  it('gives each instrument one row, furthest stage first', () => {
    expect(rows.map((r) => [r.instId, r.stage, r.outcome])).toEqual([
      ['FILL-USDT-SWAP', 'execution', 'pass'],
      ['VETO-USDT-SWAP', 'llm', 'reject'],
      ['FLAT-USDT-SWAP', 'setup', 'reject'],
      ['OLD-USDT-SWAP', 'universe', 'reject'],
    ]);
  });

  it('reads score and direction from the stages that carry them, and colours AI refusals as vetoes', () => {
    expect(rows[0]).toMatchObject({ score: 74, direction: 'long' });
    expect(rows[1]).toMatchObject({ score: 63, direction: 'short', tone: 'veto', reasonCode: 'LLM_VETO' });
    expect(rows[2]).toMatchObject({ score: null, direction: null, tone: 'reject' });
  });

  it('filters by text, stage and reason', () => {
    expect(filterRows(rows, { text: 'fill', stage: null, reason: null }).map((r) => r.instId)).toEqual(['FILL-USDT-SWAP']);
    expect(filterRows(rows, { text: '', stage: 'setup', reason: null })).toHaveLength(1);
    expect(filterRows(rows, { text: '', stage: null, reason: 'NEW_LISTING' }).map((r) => r.instId)).toEqual(['OLD-USDT-SWAP']);
    expect(filterRows(rows, { text: 'zzz', stage: null, reason: null })).toEqual([]);
  });
});
