import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { setHashQuery, useHashQuery, usePoll } from '../lib/hooks';
import type { CycleSummary, DecisionEvent } from '../lib/types';
import { useDashboard } from './dashboard-store';

const LIST_LIMIT = 200;

interface CycleView {
  /** Oldest first, ready for the scrubber. */
  cycles: CycleSummary[];
  /** True when following the latest cycle (no `cycle` in the URL). */
  live: boolean;
  summary: CycleSummary | null;
  /** The cycle before the selected one, for "vs previous" deltas. */
  previous: CycleSummary | null;
  events: DecisionEvent[];
  loading: boolean;
  select(id: string | null): void;
  /** Moves the selection one cycle older (-1) or newer (+1). */
  step(direction: -1 | 1): void;
}

const Ctx = createContext<CycleView | null>(null);

export function useCycleView(): CycleView {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCycleView outside CycleViewProvider');
  return v;
}

/** The URL (`?cycle=ID`) is the only source of truth for which cycle is shown; no cycle in the URL means "live". */
export function CycleViewProvider({ children }: { children: ReactNode }) {
  const { cycle: latest, cycleEvents: latestEvents } = useDashboard();
  const wanted = useHashQuery().get('cycle');
  const list = usePoll<CycleSummary[]>(`/api/cycles?limit=${LIST_LIMIT}`, 60_000);
  const cache = useRef(new Map<string, { summary: CycleSummary; events: DecisionEvent[] }>());
  const [past, setPast] = useState<{ summary: CycleSummary; events: DecisionEvent[] } | null>(null);
  const [loading, setLoading] = useState(false);

  // A new latest cycle changes the list: refresh it right away instead of waiting for the poll.
  useEffect(() => {
    if (latest) list.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest?.cycleId]);

  useEffect(() => {
    if (!wanted) return setPast(null);
    const hit = cache.current.get(wanted);
    if (hit) return setPast(hit);
    let live = true;
    setLoading(true);
    api<{ summary: CycleSummary; events: DecisionEvent[] }>(`/api/cycle?id=${encodeURIComponent(wanted)}`).then(
      (r) => {
        cache.current.set(wanted, r);
        if (live) setPast(r);
      },
      () => live && setPast(null),
    ).finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [wanted]);

  const cycles = useMemo(() => [...(list.data ?? [])].sort((a, b) => a.startedAt - b.startedAt), [list.data]);
  const isLive = !wanted || (past === null && !loading);
  const summary = isLive ? latest : (past?.summary ?? null);
  const events = isLive ? latestEvents : (past?.events ?? []);
  const index = summary ? cycles.findIndex((c) => c.cycleId === summary.cycleId) : -1;

  const value = useMemo<CycleView>(
    () => ({
      cycles,
      live: isLive,
      summary,
      previous: index > 0 ? (cycles[index - 1] ?? null) : null,
      events,
      loading,
      select: (id) => setHashQuery({ cycle: id === latest?.cycleId ? null : id }),
      step: (d) => {
        const next = cycles[index + d];
        if (next) setHashQuery({ cycle: next.cycleId === latest?.cycleId ? null : next.cycleId });
      },
    }),
    [cycles, isLive, summary, index, events, loading, latest?.cycleId],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
