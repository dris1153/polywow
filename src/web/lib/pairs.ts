import type { Stage } from '../../shared/decision-types';
import { FUNNEL_STAGES } from './funnel';
import { toneOf, type Tone } from './reasons';
import type { DecisionEvent } from './types';

export interface PairRow {
  instId: string;
  /** The furthest stage the pair reached in this cycle. */
  stage: Stage;
  /** How it ended there: 'pass' only for a pair that went through every stage up to that one (an order placed, or the last check it met). */
  outcome: 'pass' | 'reject' | 'error';
  reasonCode: string;
  reasonText: string;
  tone: Tone;
  /** Rank score, when the pair got that far. */
  score: number | null;
  direction: 'long' | 'short' | null;
  /** Index of `stage` in the funnel: the sort key (the further, the more interesting). */
  depth: number;
}

const stageIndex = (s: Stage) => FUNNEL_STAGES.indexOf(s);

/** One row per instrument of a cycle: where it ended and why. Furthest stage first, then rank score. */
export function pairRows(events: DecisionEvent[]): PairRow[] {
  const byPair = new Map<string, DecisionEvent[]>();
  for (const e of events) {
    if (e.instId === null || e.outcome === 'info' || stageIndex(e.stage) < 0) continue;
    byPair.set(e.instId, [...(byPair.get(e.instId) ?? []), e]);
  }

  const rows: PairRow[] = [];
  for (const [instId, list] of byPair) {
    const ordered = list.sort((a, b) => stageIndex(a.stage) - stageIndex(b.stage) || a.ts - b.ts || a.id.localeCompare(b.id));
    const last = ordered.at(-1)!;
    const score = ordered.find((e) => e.stage === 'rank' && typeof e.metrics.score === 'number')?.metrics.score;
    const direction = ordered.find((e) => e.stage === 'setup' && e.metrics.direction)?.metrics.direction;
    rows.push({
      instId,
      stage: last.stage,
      outcome: last.outcome as PairRow['outcome'],
      reasonCode: last.reasonCode,
      reasonText: last.reasonText,
      tone: toneOf(last),
      score: typeof score === 'number' ? score : null,
      direction: direction === 'long' || direction === 'short' ? direction : null,
      depth: stageIndex(last.stage),
    });
  }
  return rows.sort((a, b) => b.depth - a.depth || (b.score ?? -1) - (a.score ?? -1) || a.instId.localeCompare(b.instId));
}

export interface PairFilter {
  text: string;
  stage: Stage | null;
  reason: string | null;
}

export function filterRows(rows: PairRow[], f: PairFilter): PairRow[] {
  const q = f.text.trim().toUpperCase();
  return rows.filter((r) => (!q || r.instId.includes(q)) && (!f.stage || r.stage === f.stage) && (!f.reason || r.reasonCode === f.reason));
}
