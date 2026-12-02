import type { Stage } from '../../shared/decision-types';
import type { Trace, TraceStep } from './trace';

/** One side of a comparison: a pair seen in one scan cycle. A missing cycle means the latest one. */
export interface Side {
  pair: string | null;
  cycle: string | null;
}

export interface StageDiff {
  stage: Stage;
  a: TraceStep;
  b: TraceStep;
  differs: boolean;
}

/** Sides live in the URL: `?a=PAIR&ac=CYCLE&b=PAIR&bc=CYCLE`. */
export function parseSides(q: URLSearchParams): { a: Side; b: Side } {
  const side = (pair: string, cycle: string): Side => ({ pair: q.get(pair) || null, cycle: q.get(cycle) || null });
  return { a: side('a', 'ac'), b: side('b', 'bc') };
}

export const sideParams = (key: 'a' | 'b', side: Side): Record<string, string | null> => ({ [key]: side.pair, [`${key}c`]: side.cycle });

/** Two traces stage by stage. Two steps differ when the outcome or the recorded reason differs, not when only the numbers do. */
export function diffTraces(a: Trace, b: Trace): { rows: StageDiff[]; firstDiff: Stage | null } {
  const rows = a.steps.map((step, i) => {
    const other = b.steps[i]!;
    return { stage: step.stage, a: step, b: other, differs: step.status !== other.status || step.reasonCode !== other.reasonCode };
  });
  return { rows, firstDiff: rows.find((r) => r.differs)?.stage ?? null };
}
