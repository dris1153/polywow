import { useState } from 'react';
import type { Stage } from '../../shared/decision-types';
import { CandidateCard } from '../components/candidate-card';
import { DecisionFunnel } from '../components/decision-funnel';
import { MarketBanner } from '../components/market-banner';
import { StageDrawer } from '../components/stage-drawer';
import { Empty, Panel } from '../components/ui';
import { stageStats } from '../lib/funnel';
import { useDashboard } from '../state/dashboard-store';

/** Home: regime, scan timing, the funnel and what became of every candidate, on one screen. */
export function FunnelPage() {
  const { cycle, cycleEvents, status, engine, reload } = useDashboard();
  const [selected, setSelected] = useState<Stage | null>(null);
  const stats = stageStats(cycle, cycleEvents);

  return (
    <div className="space-y-4">
      <MarketBanner cycle={cycle} status={status} onScan={reload} />
      <DecisionFunnel stats={stats} selected={selected} scanning={status?.scanning ?? false} onSelect={(s) => setSelected(selected === s ? null : s)} />
      {selected && <StageDrawer stage={selected} stat={stats.find((s) => s.stage === selected)} events={cycleEvents} onClose={() => setSelected(null)} />}
      <Panel title={`Candidates (${cycle?.candidates.length ?? 0})`}>
        {!cycle || cycle.candidates.length === 0 ? (
          <Empty>No pair made it through this cycle. Click a funnel stage above to see why pairs were dropped.</Empty>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cycle.candidates.map((c) => (
              <CandidateCard key={c.instId} candidate={c} cycleId={cycle.cycleId} events={cycleEvents} engine={engine} onChanged={reload} />
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
