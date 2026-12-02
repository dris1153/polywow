import { usePoll } from '../lib/hooks';
import type { CycleSummary, DecisionEvent } from '../lib/types';
import { useDashboard } from './dashboard-store';

/** Summary and events of one scan cycle; no id means the latest. Data of a previously requested cycle is never shown as the new one. */
export function useSideData(cycleId: string | null) {
  const { cycle: latest } = useDashboard();
  const id = cycleId ?? latest?.cycleId ?? null;
  const r = usePoll<{ summary: CycleSummary; events: DecisionEvent[] }>(id ? `/api/cycle?id=${encodeURIComponent(id)}` : null, 30_000);
  const fresh = r.data && r.data.summary.cycleId === id ? r.data : null;
  return { id, summary: fresh?.summary ?? null, events: fresh?.events ?? [], loading: id !== null && !fresh && !r.error, error: r.error };
}
