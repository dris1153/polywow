import { useMemo } from 'react';
import type { Side } from '../../lib/compare';
import { fmtDateTime, fmtPrice } from '../../lib/format';
import { STAGE_LABEL } from '../../lib/funnel';
import { pairRows } from '../../lib/pairs';
import type { Trace } from '../../lib/trace';
import type { CycleSummary, DecisionEvent } from '../../lib/types';
import { useCycleView } from '../../state/cycle-store';

const field = 'w-full min-w-0 rounded-lg border border-line-strong bg-panel px-2 py-1.5 text-xs outline-none focus:border-accent max-sm:min-h-11';
const short = (id: string) => id.replace('-USDT-SWAP', '');

interface Props {
  name: 'A' | 'B';
  side: Side;
  /** The cycle actually shown (the latest when the side names none). */
  summary: CycleSummary | null;
  events: DecisionEvent[];
  trace: Trace;
  onChange: (next: Side) => void;
}

/** Pickers for the pair and the cycle of one side, then what happened to that pair there. */
export function SideHeader({ name, side, summary, events, trace, onChange }: Props) {
  const { cycles } = useCycleView();
  const pairs = useMemo(() => pairRows(events).map((r) => r.instId), [events]);
  const options = side.pair && !pairs.includes(side.pair) ? [side.pair, ...pairs] : pairs;
  const candidate = summary?.candidates.find((c) => c.instId === side.pair) ?? null;
  const stopped = trace.steps.find((s) => s.stage === trace.stoppedAt);
  const reached = trace.steps.some((s) => s.status !== 'pending');

  return (
    <div className="min-w-0 space-y-2">
      <p className="label">Side {name}</p>
      <select aria-label={`Pair ${name}`} value={side.pair ?? ''} onChange={(e) => onChange({ ...side, pair: e.target.value || null })} className={field}>
        <option value="">Choose a pair…</option>
        {options.map((id) => (
          <option key={id} value={id}>
            {short(id)}
          </option>
        ))}
      </select>
      <select aria-label={`Cycle ${name}`} value={side.cycle ?? ''} onChange={(e) => onChange({ ...side, cycle: e.target.value || null })} className={field}>
        <option value="">Latest cycle</option>
        {[...cycles].reverse().map((c) => (
          <option key={c.cycleId} value={c.cycleId}>
            {fmtDateTime(c.startedAt)} · {c.regime}
          </option>
        ))}
      </select>
      {side.pair && (
        <div className="pt-1">
          <p className="display text-3xl leading-none">
            {short(side.pair)}
            {candidate && <span className={`ml-2 align-middle font-mono text-xs uppercase ${candidate.direction === 'long' ? 'text-long' : 'text-short'}`}>{candidate.direction}</span>}
          </p>
          <p className="mt-1 text-xs text-mute">{summary ? `cycle ${fmtDateTime(summary.startedAt)}` : 'loading…'}</p>
          <p className="mt-1 text-sm">{!reached ? 'No recorded decision.' : stopped ? <>Stopped at <b>{STAGE_LABEL[stopped.stage]}</b></> : 'Went through every check it reached.'}</p>
          {candidate && (
            <p className="num mt-1 text-xs text-mute">
              entry {fmtPrice(candidate.entry)} · stop {fmtPrice(candidate.stopLoss)} · target {fmtPrice(candidate.takeProfit)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
