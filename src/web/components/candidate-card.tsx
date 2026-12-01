import { post } from '../lib/api';
import { fmtDuration, fmtPrice } from '../lib/format';
import { useNow } from '../lib/hooks';
import { fateOf } from '../lib/funnel';
import type { Candidate } from '../../shared/decision-types';
import type { DecisionEvent, EngineStatus } from '../lib/types';
import { AiVerdictPanel } from './ai-verdict-panel';
import { ScoreRing } from './score-breakdown-bars';
import { Button, Chip } from './ui';

interface Props {
  candidate: Candidate;
  cycleId: string;
  events: DecisionEvent[];
  engine: EngineStatus | null;
  onChanged: () => void;
}

export function CandidateCard({ candidate: c, cycleId, events, engine, onChanged }: Props) {
  const now = useNow();
  const mine = events.filter((e) => e.instId === c.instId);
  const fate = fateOf(c.instId, mine);
  const waiting = engine?.awaiting?.find((a) => a.id === `${cycleId}:${c.instId}`);
  const act = (what: 'approve' | 'reject') => post(`/api/candidates/${what}`, { id: waiting?.id }).then(onChanged, onChanged);

  return (
    <article className="rounded-lg border border-line bg-panel p-4">
      <header className="flex items-center gap-3">
        <ScoreRing score={c.score} />
        <div className="min-w-0 flex-1">
          <a href={`#/pair/${c.instId}`} className="block truncate font-semibold hover:text-accent">
            {c.instId.replace('-USDT-SWAP', '')}
            <span className="text-mute">/USDT</span>
          </a>
          <p className="text-xs text-mute">{c.setup.replace('_', ' ')}</p>
        </div>
        <span className={`rounded px-2 py-1 text-xs font-bold uppercase ${c.direction === 'long' ? 'bg-long/15 text-long' : 'bg-short/15 text-short'}`}>{c.direction}</span>
      </header>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
        {[['Entry', c.entry], ['Stop', c.stopLoss], ['Target', c.takeProfit]].map(([k, v]) => (
          <div key={String(k)}>
            <dt className="text-mute">{k}</dt>
            <dd className="font-mono">{fmtPrice(v as number)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 border-t border-line pt-3">
        <AiVerdictPanel events={mine} />
      </div>
      <footer className="mt-3 flex items-center justify-between gap-2">
        <Chip tone={fate.tone}>{fate.label}</Chip>
        {waiting && (
          <span className="flex items-center gap-2">
            <span className="font-mono text-xs text-mute">{fmtDuration(waiting.expiresAt - now)}</span>
            <Button variant="primary" onClick={() => act('approve')}>
              Approve
            </Button>
            <Button onClick={() => act('reject')}>Reject</Button>
          </span>
        )}
      </footer>
    </article>
  );
}
