import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { gameState, type GameState } from '../lib/game-state';
import { usePoll } from '../lib/hooks';
import type { BacktestReport, DecisionEvent, GateInfo, OutcomeStats, Trade } from '../lib/types';
import { useCycleView } from './cycle-store';
import { useDashboard } from './dashboard-store';

const DAY = 86_400_000;
const Ctx = createContext<GameState | null>(null);

export const useGame = (): GameState => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useGame outside GameProvider');
  return v;
};

const resolved = (stats: OutcomeStats[], outcomes: string[]) => stats.filter((s) => outcomes.includes(s.outcome)).reduce((a, s) => a + s.resolved, 0);

/**
 * Gathers the discipline signals for the HUD. It reads only gate state, engine state, cycle health, stop repairs
 * and shadow sample sizes; account results are never fetched here.
 */
export function GameProvider({ children }: { children: ReactNode }) {
  const { engine, status, wsUp, cycle } = useDashboard();
  const { cycles } = useCycleView();
  const gate = usePoll<GateInfo>('/api/gate', 60_000).data;
  const reportId = gate?.latest?.id;
  const report = usePoll<{ report: BacktestReport }>(reportId ? `/api/backtest?id=${reportId}` : null, 300_000).data?.report;
  const manage = usePoll<DecisionEvent[]>('/api/events?stage=manage&limit=100', 60_000).data;
  const ai = usePoll<OutcomeStats[]>('/api/ai/stats', 60_000).data;
  const trades = usePoll<Trade[]>('/api/trades?limit=1', 60_000).data;

  const state = useMemo(() => {
    const checks = report?.gate.checks ?? [];
    const since = Date.now() - DAY;
    return gameState({
      gate: gate ? { allowed: gate.allowed, checksPassed: checks.filter((c) => c.pass).length, checksTotal: checks.length } : null,
      engine,
      cycles,
      stopRepairs24h: (manage ?? []).filter((e) => e.reasonCode === 'SL_MISSING_FIXED' && e.ts > since).length,
      ai: { keptResolved: resolved(ai ?? [], ['approve', 'reduce']), refusedResolved: resolved(ai ?? [], ['veto', 'jev_reject']) },
      hasFilledTrade: (trades?.length ?? 0) > 0,
      live: { wsUp, scanning: status?.scanning ?? false, candidates: cycle?.candidates.length ?? 0 },
    });
  }, [gate, report, engine, cycles, manage, ai, trades, wsUp, status?.scanning, cycle]);

  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}
