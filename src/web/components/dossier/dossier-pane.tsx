import { useMemo } from 'react';
import type { Candle } from '../../../server/okx/okx-types';
import { fmtDateTime } from '../../lib/format';
import { STAGE_LABEL } from '../../lib/funnel';
import { usePoll } from '../../lib/hooks';
import { signalMarkers } from '../../lib/markers';
import { chartTheme } from '../../lib/chart-theme';
import { buildTrace } from '../../lib/trace';
import type { DecisionEvent, Trade } from '../../lib/types';
import { useCycleView } from '../../state/cycle-store';
import { AiVerdictPanel } from '../ai-verdict-panel';
import { EventFeed } from '../event-feed';
import { PairChart, type PriceLineSpec } from '../pair-chart';
import { ScoreBreakdownBars, ScoreRing } from '../score-breakdown-bars';
import { Empty, Panel } from '../ui';
import { WhyTrace } from './why-trace';

const HOUR_MS = 3_600_000;

/** Right-hand detail pane: where one pair stopped in the selected cycle and why, with the chart, AI verdicts and the pair's own history. */
export function DossierPane({ instId, onClose }: { instId: string; onClose: () => void }) {
  const { summary, events, live } = useCycleView();
  const candles = usePoll<{ candles: Candle[] }>(`/api/candles?instId=${instId}&bar=1H`, 10_000);
  const history = usePoll<DecisionEvent[]>(`/api/events?instId=${instId}&limit=500`, 30_000);
  const trades = usePoll<Trade[]>('/api/trades?limit=50', 15_000);

  const trace = useMemo(() => buildTrace(events, instId), [events, instId]);
  const candidate = summary?.candidates.find((c) => c.instId === instId) ?? null;
  const trade = trades.data?.find((t) => t.instId === instId && (t.status === 'open' || t.status === 'pending')) ?? null;
  const firstTs = candles.data?.candles[0]?.ts ?? 0;
  const markers = useMemo(() => signalMarkers(history.data ?? []).filter((m) => m.candleTs >= firstTs), [history.data, firstTs]);
  const focusTs = summary ? Math.floor(summary.startedAt / HOUR_MS) * HOUR_MS - HOUR_MS : undefined; // the scan runs right after that candle closed

  const lines = useMemo<PriceLineSpec[]>(() => {
    const src = candidate ?? trade;
    if (!src) return [];
    const t = chartTheme();
    return [
      { price: src.entry, title: 'entry', color: t.ink },
      { price: src.stopLoss, title: 'stop', color: t.down },
      { price: src.takeProfit, title: 'target', color: t.up },
    ];
  }, [candidate, trade]);

  const stopped = trace.steps.find((s) => s.stage === trace.stoppedAt);
  const pairEvents = events.filter((e) => e.instId === instId);

  return (
    <div className="space-y-4">
      <section className="card px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="label">Pair dossier{summary ? ` · cycle ${fmtDateTime(summary.startedAt)}` : ''}</p>
            <h2 className="display mt-1 text-4xl leading-none">
              {instId.replace('-USDT-SWAP', '')}
              <span className="text-mute">/USDT</span>
              {candidate && <span className={`ml-3 align-middle font-mono text-xs uppercase ${candidate.direction === 'long' ? 'text-long' : 'text-short'}`}>{candidate.direction}</span>}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <a href={`#/compare?a=${instId}${summary && !live ? `&ac=${summary.cycleId}` : ''}`} className="rounded-md px-2 py-1 text-xs text-mute hover:bg-raised hover:text-ink max-sm:grid max-sm:min-h-11 max-sm:place-items-center">
              Compare
            </a>
            <button onClick={onClose} aria-label="Close dossier" className="rounded-md px-2 py-1 text-sm text-mute hover:bg-raised hover:text-ink max-sm:size-11">
              ✕
            </button>
          </div>
        </div>
        <p className="mt-3 text-sm">
          {trace.steps.every((s) => s.status === 'pending')
            ? 'This pair has no recorded decision in the selected cycle.'
            : stopped
              ? <>Stopped at <b>{STAGE_LABEL[stopped.stage]}</b>{stopped.reasonText ? <span className="text-mute">: {stopped.reasonText}</span> : null}</>
              : 'Went through every check it reached.'}
        </p>
      </section>

      <WhyTrace trace={trace} />

      <Panel title="1H candles" right={<span className="label">● this cycle</span>}>
        {candles.error ? <Empty>{candles.error}</Empty> : <PairChart candles={candles.data?.candles ?? []} markers={markers} lines={lines} focusTs={focusTs} height={380} />}
      </Panel>

      {candidate && (
        <Panel title="Candidate">
          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <ScoreRing score={candidate.score} size={52} />
                <p className="text-xs text-mute">
                  {candidate.setup.replace('_', ' ')}, reward/risk {candidate.rr.toFixed(1)}
                </p>
              </div>
              <ScoreBreakdownBars parts={candidate.scoreBreakdown} />
            </div>
            <div className="space-y-4">
              <ul className="list-disc space-y-1 pl-4 text-xs text-mute">
                {candidate.facts.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <AiVerdictPanel events={pairEvents} />
            </div>
          </div>
        </Panel>
      )}

      <Panel title="History of this pair">
        <div className="max-h-96 overflow-y-auto">
          <EventFeed events={(history.data ?? []).slice(0, 60)} showInst={false} />
        </div>
      </Panel>
    </div>
  );
}
