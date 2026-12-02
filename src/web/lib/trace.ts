import type { CheckUnit, Stage } from '../../shared/decision-types';
import { FUNNEL_STAGES } from './funnel';
import { toneOf, type Tone } from './reasons';
import type { DecisionEvent } from './types';

export interface CheckInfo {
  value: number;
  threshold: number;
  kind: 'min' | 'max';
  unit: CheckUnit;
  /** True when the value meets the threshold. */
  ok: boolean;
}

export interface TraceStep {
  stage: Stage;
  /** 'pending' = the pair never got this far in the cycle. */
  status: 'pass' | 'reject' | 'error' | 'pending';
  reasonCode: string | null;
  reasonText: string;
  tone: Tone;
  /** Present when the event recorded a numeric check (events written before the threshold change fall back to the text). */
  check: CheckInfo | null;
}

export interface Trace {
  steps: TraceStep[];
  /** First stage the pair failed at, or null when it went through everything it reached. */
  stoppedAt: Stage | null;
}

const UNITS: CheckUnit[] = ['usd', 'pct', 'atr', 'days', 'score', 'rank'];

export function checkOf(metrics: DecisionEvent['metrics']): CheckInfo | null {
  const { value, threshold, kind, unit } = metrics;
  if (typeof value !== 'number' || typeof threshold !== 'number' || (kind !== 'min' && kind !== 'max') || !UNITS.includes(unit as CheckUnit)) return null;
  return { value, threshold, kind, unit: unit as CheckUnit, ok: kind === 'min' ? value >= threshold : value <= threshold };
}

/** One row per funnel stage for one pair in one cycle: what happened, with the real value against its threshold where recorded. */
export function buildTrace(events: DecisionEvent[], instId: string): Trace {
  const mine = events.filter((e) => e.instId === instId && e.outcome !== 'info');
  const steps: TraceStep[] = FUNNEL_STAGES.map((stage) => {
    const last = mine.filter((e) => e.stage === stage).sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id)).at(-1);
    if (!last) return { stage, status: 'pending', reasonCode: null, reasonText: '', tone: 'info', check: null };
    return { stage, status: last.outcome as TraceStep['status'], reasonCode: last.reasonCode, reasonText: last.reasonText, tone: toneOf(last), check: checkOf(last.metrics) };
  });
  return { steps, stoppedAt: steps.find((s) => s.status === 'reject' || s.status === 'error')?.stage ?? null };
}

const compact = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}K` : String(Math.round(n)));

/** Human text of a check value or threshold in its own unit. */
export function fmtCheck(unit: CheckUnit, n: number): string {
  switch (unit) {
    case 'usd': return `$${compact(n)}`;
    case 'pct': return `${Number(n.toFixed(3))}%`;
    case 'atr': return `${Number(n.toFixed(2))} ATR`;
    case 'days': return `${Math.round(n)} d`;
    case 'rank': return `#${Math.round(n)}`;
    case 'score': return String(Math.round(n));
  }
}
