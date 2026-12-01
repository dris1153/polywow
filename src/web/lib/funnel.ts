import type { CycleSummary, DecisionEvent } from './types';
import type { Stage } from '../../shared/decision-types';
import { reasonLabel, toneOf, type Tone } from './reasons';

export const FUNNEL_STAGES: Stage[] = ['universe', 'liquidity', 'regime', 'setup', 'filter', 'rank', 'jev', 'llm', 'risk', 'execution'];

export const STAGE_LABEL: Record<string, string> = {
  universe: 'Universe', liquidity: 'Liquidity', regime: 'Regime', setup: 'Setup', filter: 'Filters', rank: 'Rank', jev: 'Jev', llm: 'LLM', risk: 'Risk', execution: 'Orders',
};

export interface StageStat {
  stage: Stage;
  in: number;
  pass: number;
}

const decided = (e: DecisionEvent) => e.instId !== null && (e.outcome === 'pass' || e.outcome === 'reject' || e.outcome === 'error');

/** Scan stages come from the cycle summary; AI, risk and order stages are counted from their events. */
export function stageStats(cycle: CycleSummary | null, events: DecisionEvent[]): StageStat[] {
  return FUNNEL_STAGES.map((stage) => {
    const counted = (cycle?.stageCounts as Record<string, { in: number; pass: number }> | undefined)?.[stage];
    if (counted) return { stage, ...counted };
    const own = events.filter((e) => e.stage === stage && decided(e));
    return { stage, in: own.length, pass: own.filter((e) => e.outcome === 'pass').length };
  });
}

export interface ReasonGroup {
  code: string;
  count: number;
  instIds: string[];
  tone: Tone;
}

/** The "why not chosen" view: rejects of one stage grouped by reason code. Counts add up to `in - pass`. */
export function groupRejects(events: DecisionEvent[], stage: Stage): ReasonGroup[] {
  const groups = new Map<string, ReasonGroup>();
  for (const e of events) {
    if (e.stage !== stage || !decided(e) || e.outcome === 'pass') continue;
    const g = groups.get(e.reasonCode) ?? { code: e.reasonCode, count: 0, instIds: [], tone: toneOf(e) };
    g.count++;
    if (e.instId) g.instIds.push(e.instId);
    groups.set(e.reasonCode, g);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}

export interface Fate {
  label: string;
  tone: Tone;
}

const LATE: Stage[] = ['jev', 'llm', 'risk', 'execution'];

/** What finally happened to one candidate: the last AI, risk or order event recorded for it in this cycle. */
export function fateOf(instId: string, events: DecisionEvent[]): Fate {
  const mine = events.filter((e) => e.instId === instId && LATE.includes(e.stage) && e.outcome !== 'info').sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
  const last = mine.at(-1);
  if (!last) return { label: 'Candidate (AI gate off)', tone: 'info' };
  if (last.stage === 'execution' && last.outcome === 'pass') return { label: 'Order placed', tone: 'pass' };
  if (last.stage === 'llm' && last.outcome === 'pass') return { label: 'Approved, no order yet', tone: 'pass' };
  if (last.stage === 'jev' && last.outcome === 'pass') return { label: 'Passed Jev', tone: 'pass' };
  return { label: `${reasonLabel(last.reasonCode)}`, tone: toneOf(last) };
}
