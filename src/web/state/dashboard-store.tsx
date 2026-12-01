import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { usePoll } from '../lib/hooks';
import { onSocketStatus, subscribe } from '../lib/socket';
import type { CycleSummary, DecisionEvent, EngineStatus, Status } from '../lib/types';

const FEED_CAP = 500;

interface Dashboard {
  status: Status | null;
  engine: EngineStatus | null;
  /** Latest scan cycle and every event recorded for it (scan, AI, risk and execution stages). */
  cycle: CycleSummary | null;
  cycleEvents: DecisionEvent[];
  /** Newest-first live feed of the events that arrived while the page was open. */
  feed: DecisionEvent[];
  wsUp: boolean;
  reload: () => void;
}

const Ctx = createContext<Dashboard | null>(null);

export const useDashboard = (): Dashboard => {
  const value = useContext(Ctx);
  if (!value) throw new Error('useDashboard outside DashboardProvider');
  return value;
};

export function DashboardProvider({ children }: { children: ReactNode }) {
  const status = usePoll<Status>('/api/status', 5000);
  const engine = usePoll<EngineStatus>('/api/engine', 4000);
  const [cycle, setCycle] = useState<CycleSummary | null>(null);
  const [cycleEvents, setCycleEvents] = useState<DecisionEvent[]>([]);
  const [feed, setFeed] = useState<DecisionEvent[]>([]);
  const [wsUp, setWsUp] = useState(false);

  useEffect(() => {
    let live = true;
    const adopt = (summary: CycleSummary) => {
      setCycle(summary);
      api<{ events: DecisionEvent[] }>(`/api/cycle?id=${encodeURIComponent(summary.cycleId)}`).then((r) => live && setCycleEvents(r.events), () => undefined);
    };
    api<CycleSummary[]>('/api/cycles?limit=1').then((list) => live && list[0] && adopt(list[0]), () => undefined);
    const offCycle = subscribe('cycle', (d) => {
      adopt(d as CycleSummary);
      status.reload();
    });
    const offDecision = subscribe('decision', (d) => {
      const batch = d as DecisionEvent[];
      setFeed((f) => [...batch.slice().reverse(), ...f].slice(0, FEED_CAP));
      setCycleEvents((cur) => {
        const known = new Set(cur.map((e) => e.id));
        const fresh = batch.filter((e) => e.cycleId === cur[0]?.cycleId && !known.has(e.id));
        return fresh.length ? [...fresh, ...cur] : cur;
      });
    });
    const offStatus = onSocketStatus(setWsUp);
    return () => {
      live = false;
      offCycle();
      offDecision();
      offStatus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo<Dashboard>(
    () => ({ status: status.data, engine: engine.data, cycle, cycleEvents, feed, wsUp, reload: () => (status.reload(), engine.reload()) }),
    [status.data, engine.data, cycle, cycleEvents, feed, wsUp, status.reload, engine.reload],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
