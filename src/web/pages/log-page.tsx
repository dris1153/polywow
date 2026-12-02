import { useEffect, useMemo, useState } from 'react';
import { EventFeed } from '../components/event-feed';
import { Button, Panel } from '../components/ui';
import { api } from '../lib/api';
import { FUNNEL_STAGES, STAGE_LABEL } from '../lib/funnel';
import type { DecisionEvent } from '../lib/types';
import { useCycleView } from '../state/cycle-store';
import { useDashboard } from '../state/dashboard-store';

const PAGE = 200;
const MAX_ROWS = 2000;
const field = 'rounded-lg border border-line-strong bg-panel px-3 py-1.5 text-sm outline-none focus:border-accent max-sm:min-h-11';

/** Every decision the engine recorded, newest first, filterable; each row links to the scan cycle it came from. */
export function LogPage() {
  const { feed } = useDashboard();
  const { cycles, latestId } = useCycleLinks();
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
    const text = instId.trim().toUpperCase();
    if (text) p.set('instId', text.includes('-') ? text : `${text}-USDT-SWAP`);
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
  const fresh = useMemo(() => {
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

  const cycleHref = (id: string) => (cycles.has(id) ? (id === latestId ? '#/' : `#/?cycle=${id}`) : null);

  return (
    <Panel
      title="Decision log"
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
      <EventFeed events={[...fresh, ...rows]} cycleHref={cycleHref} />
      {more && rows.length > 0 && (
        <div className="mt-4 text-center">
          <Button onClick={older}>Load older</Button>
        </div>
      )}
    </Panel>
  );
}

/** Which scan cycles can be opened from a log row, and which one is the latest. */
function useCycleLinks() {
  const { cycles } = useCycleView();
  return useMemo(() => ({ cycles: new Set(cycles.map((c) => c.cycleId)), latestId: cycles.at(-1)?.cycleId ?? null }), [cycles]);
}
