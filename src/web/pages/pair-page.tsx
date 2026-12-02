import { useMemo, useState, type FormEvent } from 'react';
import { AiVerdictPanel } from '../components/ai-verdict-panel';
import { EventFeed } from '../components/event-feed';
import { PairChart, type PriceLineSpec } from '../components/pair-chart';
import { ScoreBreakdownBars, ScoreRing } from '../components/score-breakdown-bars';
import { Button, Chip, Empty, Panel } from '../components/ui';
import { chartTheme } from '../lib/chart-theme';
import { usePoll } from '../lib/hooks';
import { signalMarkers } from '../lib/markers';
import type { DecisionEvent, Trade } from '../lib/types';
import type { Candle } from '../../server/okx/okx-types';
import { useDashboard } from '../state/dashboard-store';

const normalize = (v: string) => {
  const s = v.trim().toUpperCase();
  return s.includes('-') ? s : `${s}-USDT-SWAP`;
};

export function PairPage({ instId }: { instId: string }) {
  const { cycle, cycleEvents } = useDashboard();
  const [query, setQuery] = useState(instId.replace('-USDT-SWAP', ''));
  const candles = usePoll<{ candles: Candle[] }>(`/api/candles?instId=${instId}&bar=1H`, 10_000);
  const history = usePoll<DecisionEvent[]>(`/api/events?instId=${instId}&limit=500`, 30_000);
  const trades = usePoll<Trade[]>('/api/trades?limit=50', 15_000);

  const candidate = cycle?.candidates.find((c) => c.instId === instId) ?? null;
  const trade = trades.data?.find((t) => t.instId === instId && (t.status === 'open' || t.status === 'pending')) ?? null;
  const firstTs = candles.data?.candles[0]?.ts ?? 0;
  const markers = useMemo(() => signalMarkers(history.data ?? []).filter((m) => m.candleTs >= firstTs), [history.data, firstTs]);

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

  const go = (e: FormEvent) => {
    e.preventDefault();
    location.hash = `#/pair/${normalize(query)}`;
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
        <form onSubmit={go} className="flex items-center gap-2">
          <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Pair" placeholder="BTC or BTC-USDT-SWAP" className="w-56 rounded border border-line bg-panel px-3 py-1.5 text-sm uppercase" />
          <Button type="submit">Open</Button>
          <h1 className="ml-3 text-lg font-semibold">{instId}</h1>
          {trade && <Chip tone="pass">{trade.status} {trade.direction}</Chip>}
        </form>
        <Panel title="1H candles" right={<Legend />}>
          {candles.error ? <Empty>{candles.error}</Empty> : <PairChart candles={candles.data?.candles ?? []} markers={markers} lines={lines} />}
        </Panel>
      </div>
      <aside className="space-y-4">
        <Panel title={candidate ? 'Current candidate' : 'Current candidate: none'}>
          {candidate ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <ScoreRing score={candidate.score} size={52} />
                <div className="text-sm">
                  <p className={candidate.direction === 'long' ? 'text-long' : 'text-short'}>{candidate.direction.toUpperCase()}</p>
                  <p className="text-xs text-mute">{candidate.setup.replace('_', ' ')}, reward/risk {candidate.rr.toFixed(1)}</p>
                </div>
              </div>
              <ScoreBreakdownBars parts={candidate.scoreBreakdown} />
              <ul className="list-disc space-y-1 pl-4 text-xs text-mute">
                {candidate.facts.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <AiVerdictPanel events={cycleEvents.filter((e) => e.instId === instId)} />
            </div>
          ) : (
            <Empty>This pair is not a candidate in the latest cycle.</Empty>
          )}
        </Panel>
        <Panel title="Decisions for this pair">
          <div className="max-h-96 overflow-y-auto">
            <EventFeed events={(history.data ?? []).slice(0, 60)} showInst={false} />
          </div>
        </Panel>
      </aside>
    </div>
  );
}

function Legend() {
  return (
    <span className="hidden gap-3 text-xs text-mute md:flex">
      <span><i className="mr-1 inline-block size-2 rounded-full bg-long" />ordered</span>
      <span><i className="mr-1 inline-block size-2 rounded-full bg-accent" />approved</span>
      <span><i className="mr-1 inline-block size-2 rounded-full bg-veto" />AI veto</span>
      <span><i className="mr-1 inline-block size-2 rounded-full bg-short" />risk reject</span>
      <span><i className="mr-1 inline-block size-2 rounded-full bg-reject" />dropped</span>
    </span>
  );
}
