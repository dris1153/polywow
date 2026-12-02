import { describe, expect, it } from 'vitest';
import { diffTraces, parseSides, sideParams } from './compare';
import { buildTrace } from './trace';
import type { DecisionEvent } from './types';

const ev = (instId: string, stage: string, outcome: string, reasonCode: string): DecisionEvent =>
  ({ id: `${instId}-${stage}`, cycleId: 'c', env: 'demo', ts: 1, stage, instId, outcome, reasonCode, reasonText: '', metrics: {} }) as unknown as DecisionEvent;

describe('parseSides', () => {
  it('reads both sides and treats a missing cycle as the latest', () => {
    const q = new URLSearchParams('a=ETH-USDT-SWAP&ac=c1&b=SOL-USDT-SWAP');
    expect(parseSides(q)).toEqual({ a: { pair: 'ETH-USDT-SWAP', cycle: 'c1' }, b: { pair: 'SOL-USDT-SWAP', cycle: null } });
    expect(parseSides(new URLSearchParams())).toEqual({ a: { pair: null, cycle: null }, b: { pair: null, cycle: null } });
  });

  it('round-trips through sideParams, clearing absent values', () => {
    expect(sideParams('b', { pair: 'X', cycle: null })).toEqual({ b: 'X', bc: null });
  });
});

describe('diffTraces', () => {
  const events = [
    ev('A', 'universe', 'pass', 'UNIVERSE_OK'),
    ev('A', 'liquidity', 'pass', 'LIQUIDITY_OK'),
    ev('A', 'regime', 'reject', 'REGIME_CHOP'),
    ev('B', 'universe', 'pass', 'UNIVERSE_OK'),
    ev('B', 'liquidity', 'reject', 'LOW_VOLUME'),
  ];

  it('marks the stages that differ and names the first one', () => {
    const d = diffTraces(buildTrace(events, 'A'), buildTrace(events, 'B'));
    expect(d.rows.filter((r) => r.differs).map((r) => r.stage)).toEqual(['liquidity', 'regime']);
    expect(d.firstDiff).toBe('liquidity');
  });

  it('finds no difference for the same trace', () => {
    const t = buildTrace(events, 'A');
    expect(diffTraces(t, t)).toMatchObject({ firstDiff: null });
  });

  it('treats a stage reached by one side only as a difference', () => {
    const d = diffTraces(buildTrace(events, 'A'), buildTrace(events, 'NONE'));
    expect(d.firstDiff).toBe('universe');
  });
});
