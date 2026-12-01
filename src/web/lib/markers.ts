import type { DecisionEvent } from './types';

const HOUR_MS = 3_600_000;

export interface SignalMarker {
  /** Open time of the 1H candle that produced the signal. */
  candleTs: number;
  direction: 'long' | 'short';
  color: string;
  label: string;
}

export const MARKER_COLORS = { executed: '#22c55e', approved: '#2dd4bf', aiVeto: '#f5a524', riskReject: '#f0524f', dropped: '#5d6b7e' } as const;

/** Past signals of one pair, coloured by what became of them: executed, approved, AI-vetoed, risk-rejected or dropped earlier. */
export function signalMarkers(events: DecisionEvent[]): SignalMarker[] {
  const byCycle = new Map<string, DecisionEvent[]>();
  for (const e of events) byCycle.set(e.cycleId, [...(byCycle.get(e.cycleId) ?? []), e]);

  const seen = new Set<string>();
  const out: SignalMarker[] = [];
  for (const e of events) {
    if (e.stage !== 'setup' || e.reasonCode !== 'SETUP_FOUND') continue;
    const direction = e.metrics.direction === 'short' ? 'short' : 'long';
    const candleTs = Math.floor(e.ts / HOUR_MS) * HOUR_MS - HOUR_MS; // the scan runs right after that candle closed
    const key = `${candleTs}:${direction}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const late = (byCycle.get(e.cycleId) ?? []).filter((x) => ['jev', 'llm', 'risk', 'execution'].includes(x.stage) && x.outcome !== 'info').sort((a, b) => a.ts - b.ts);
    const last = late.at(-1);
    const [color, label] = !last
      ? [MARKER_COLORS.dropped, 'dropped before the AI gate']
      : last.stage === 'execution' && last.outcome === 'pass' ? [MARKER_COLORS.executed, 'order placed']
      : last.stage === 'risk' ? [MARKER_COLORS.riskReject, `risk: ${last.reasonCode}`]
      : last.outcome === 'reject' && (last.stage === 'jev' || last.stage === 'llm') ? [MARKER_COLORS.aiVeto, `AI: ${last.reasonCode}`]
      : [MARKER_COLORS.approved, last.outcome === 'pass' ? 'approved, no order' : last.reasonCode];
    out.push({ candleTs, direction, color, label });
  }
  return out.sort((a, b) => a.candleTs - b.candleTs);
}
