import { useMemo, useState } from 'react';
import type { Stage } from '../../shared/decision-types';
import { BottomSheet } from '../components/bottom-sheet';
import { CandidateCard } from '../components/candidate-card';
import { DossierPane } from '../components/dossier/dossier-pane';
import { FunnelStrip } from '../components/workspace/funnel-strip';
import { HeroVerdict } from '../components/workspace/hero-verdict';
import { PairList } from '../components/workspace/pair-list';
import { FUNNEL_STAGES, groupRejects, stageStats } from '../lib/funnel';
import { setHashQuery, useHashQuery, useIsPhone } from '../lib/hooks';
import { filterRows, pairRows } from '../lib/pairs';
import { useCycleView } from '../state/cycle-store';
import { useDashboard } from '../state/dashboard-store';

/** Home workspace: verdict, funnel, candidates and the filterable pair list of the selected cycle. Stage, reason and pair live in the URL. */
export function WorkspacePage() {
  const { status, engine, reload } = useDashboard();
  const { summary, events, previous, live, loading, select } = useCycleView();
  const query = useHashQuery();
  const [text, setText] = useState('');
  const phone = useIsPhone();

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
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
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
        {phone ? (
          <BottomSheet open={pair !== null} title="Pair dossier" onClose={() => setHashQuery({ pair: null })}>
            {pair && <DossierPane key={pair} instId={pair} onClose={() => setHashQuery({ pair: null })} />}
          </BottomSheet>
        ) : pair ? (
          <DossierPane key={pair} instId={pair} onClose={() => setHashQuery({ pair: null })} />
        ) : (
          <div className="card px-6 py-12 text-center">
            <p className="display text-3xl">Pick a pair</p>
            <p className="mx-auto mt-2 max-w-sm text-sm text-mute">Choose one from the list to see, check by check, where it stopped in this cycle and why.</p>
          </div>
        )}
      </div>
    </div>
  );
}
