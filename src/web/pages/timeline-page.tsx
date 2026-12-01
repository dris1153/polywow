import { useEffect, useMemo, useState } from 'react';
import { EventFeed } from '../components/event-feed';
import { Button, Panel } from '../components/ui';
import { api } from '../lib/api';
import { FUNNEL_STAGES, STAGE_LABEL } from '../lib/funnel';
import type { DecisionEvent } from '../lib/types';
import { useDashboard } from '../state/dashboard-store';

const PAGE = 200;
const MAX_ROWS = 2000;
const field = 'rounded border border-line bg-panel px-2 py-1.5 text-sm';

export function TimelinePage() {
  const { feed } = useDashboard();
  const [stage, setStage] = useState('');
  const [outcome, setOutcome] = useState('');
  const [instId, setInstId] = useState('');
  const [rows, setRows] = useState<DecisionEvent[]>([]);
  const [more, setMore] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const query = useMemo(() => {
    const p = new URLSearchParams({ limit: String(PAGE) });
    if (stage) p.set('stage', stage);
    if (outcome) p.set('outcome', outcome);
    if (instId.trim()) p.set('instId', instId.trim().toUpperCase().includes('-') ? instId.trim().toUpperCase() : `${instId.trim().toUpperCase()}-USDT-SWAP`);
    return p;
  }, [stage, outcome, instId]);

  useEffect(() => {
    let live = true;
    api<DecisionEvent[]>(`/api/events?${query}`).then(
      (r) => live && (setRows(r), setMore(r.length === PAGE), setError(null)),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [query]);

  // Events that arrive over the socket while this page is open, if they match the filters.
  const live = useMemo(() => {
    const known = new Set(rows.map((r) => r.id));
    const want = query.get('instId');
    return feed.filter((e) => !known.has(e.id) && (!stage || e.stage === stage) && (!outcome || e.outcome === outcome) && (!want || e.instId === want) && e.ts > (rows[0]?.ts ?? 0));
  }, [feed, rows, query, stage, outcome]);

  async function older() {
    const last = rows.at(-1);
    if (!last) return;
    const p = new URLSearchParams(query);
    p.set('before', String(last.ts));
    p.set('beforeId', last.id);
    const r = await api<DecisionEvent[]>(`/api/events?${p}`).catch(() => null);
    if (!r) return;
    setRows((cur) => [...cur, ...r].slice(0, MAX_ROWS));
    setMore(r.length === PAGE);
  }

  return (
    <Panel
      title="Event timeline"
      right={
        <div className="flex flex-wrap gap-2">
          <select aria-label="Stage" value={stage} onChange={(e) => setStage(e.target.value)} className={field}>
            <option value="">All stages</option>
            {[...FUNNEL_STAGES, 'manage' as const].map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s] ?? s}
              </option>
            ))}
          </select>
          <select aria-label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} className={field}>
            <option value="">All outcomes</option>
            {['pass', 'reject', 'info', 'error'].map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
          <input aria-label="Pair" value={instId} onChange={(e) => setInstId(e.target.value)} placeholder="Pair, e.g. ETH" className={`${field} w-32 uppercase`} />
        </div>
      }
    >
      {error && <p className="mb-3 text-sm text-short">{error}</p>}
      <EventFeed events={[...live, ...rows]} />
      {more && rows.length > 0 && (
        <div className="mt-4 text-center">
          <Button onClick={older}>Load older</Button>
        </div>
      )}
    </Panel>
  );
}
