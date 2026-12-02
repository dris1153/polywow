import { useMemo, useState } from 'react';
import type { Stage } from '../../shared/decision-types';
import { CandidateCard } from '../components/candidate-card';
import { DossierPlaceholder } from '../components/workspace/dossier-placeholder';
import { FunnelStrip } from '../components/workspace/funnel-strip';
import { HeroVerdict } from '../components/workspace/hero-verdict';
import { PairList } from '../components/workspace/pair-list';
import { FUNNEL_STAGES, groupRejects, stageStats } from '../lib/funnel';
import { setHashQuery, useHashQuery } from '../lib/hooks';
import { filterRows, pairRows } from '../lib/pairs';
import { useCycleView } from '../state/cycle-store';
import { useDashboard } from '../state/dashboard-store';

/** Home workspace: verdict, funnel, candidates and the filterable pair list of the selected cycle. Stage, reason and pair live in the URL. */
export function WorkspacePage() {
  const { status, engine, reload } = useDashboard();
  const { summary, events, previous, live, loading, select } = useCycleView();
  const query = useHashQuery();
  const [text, setText] = useState('');

  const stage = FUNNEL_STAGES.find((s) => s === query.get('stage')) ?? null;
  const reason = query.get('reason');
  const pair = query.get('pair');

  const rows = useMemo(() => pairRows(events), [events]);
  const shown = useMemo(() => filterRows(rows, { text, stage, reason }), [rows, text, stage, reason]);
  const stats = useMemo(() => stageStats(summary, events), [summary, events]);
  const reasons = useMemo(() => (stage ? groupRejects(events, stage) : []), [events, stage]);

  const setStage = (s: Stage | null) => setHashQuery({ stage: s, reason: null });

  return (
    <div className={`space-y-4 transition-opacity duration-[var(--duration-base)] ${loading ? 'opacity-60' : ''}`}>
      <HeroVerdict summary={summary} live={live} status={status} onScan={reload} onBackToLive={() => select(null)} />
      <FunnelStrip stats={stats} previous={previous} selected={stage} scanning={live && (status?.scanning ?? false)} onSelect={setStage} reasons={reasons} reason={reason} onReason={(code) => setHashQuery({ reason: code })} />
      {summary && summary.candidates.length > 0 && (
        <section aria-label="Candidates" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {summary.candidates.map((c) => (
            <CandidateCard key={c.instId} candidate={c} cycleId={summary.cycleId} events={events} engine={live ? engine : null} onChanged={reload} />
          ))}
        </section>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <PairList
          rows={shown}
          total={rows.length}
          filter={{ text, stage, reason }}
          onFilter={(f) => {
            setText(f.text);
            setHashQuery({ reason: f.reason });
          }}
          selected={pair}
          onSelect={(id) => setHashQuery({ pair: pair === id ? null : id })}
        />
        <DossierPlaceholder row={rows.find((r) => r.instId === pair) ?? null} />
      </div>
    </div>
  );
}
