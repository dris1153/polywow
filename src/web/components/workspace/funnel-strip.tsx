import type { Stage } from '../../../shared/decision-types';
import { STAGE_LABEL, type ReasonGroup, type StageStat } from '../../lib/funnel';
import { reasonLabel } from '../../lib/reasons';
import type { CycleSummary } from '../../lib/types';
import { Chip } from '../ui';
import { NumberTick } from '../number-tick';

interface Props {
  stats: StageStat[];
  previous: CycleSummary | null;
  selected: Stage | null;
  scanning: boolean;
  onSelect: (stage: Stage | null) => void;
  /** Rejects of the selected stage grouped by reason; the counts add up to that stage's `in - pass`. */
  reasons: ReasonGroup[];
  reason: string | null;
  onReason: (code: string | null) => void;
}

const prevPass = (previous: CycleSummary | null, stage: Stage) => (previous?.stageCounts as Record<string, { pass: number }> | undefined)?.[stage]?.pass;

/** Funnel as ten tiles: pass count, dropped-here count, change against the previous cycle (scan stages), and the reasons of the selected stage. */
export function FunnelStrip({ stats, previous, selected, scanning, onSelect, reasons, reason, onReason }: Props) {
  const stoppedAt = stats.find((s) => s.in > 0 && s.pass === 0)?.stage;
  const top = stats[0]?.in || 1;

  return (
    <div className="space-y-3">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5 xl:grid-cols-10">
        {stats.map((s, i) => {
          const empty = s.in === 0;
          const isStop = s.stage === stoppedAt;
          const dropped = s.in - s.pass;
          const before = prevPass(previous, s.stage);
          const delta = before === undefined || empty ? null : s.pass - before;
          return (
            <li key={s.stage}>
              <button
                onClick={() => onSelect(selected === s.stage ? null : s.stage)}
                aria-pressed={selected === s.stage}
                className={`glow-hover relative flex w-full flex-col gap-1 rounded-[var(--radius-card)] border px-3 py-3 text-left ${selected === s.stage ? 'border-accent bg-raised shadow-[var(--shadow-glow)]' : 'border-line bg-panel'} ${empty ? 'opacity-45' : ''} ${scanning ? 'funnel-running' : ''}`}
              >
                <span className="label whitespace-nowrap !tracking-[0.08em]">
                  {i + 1} {STAGE_LABEL[s.stage]}
                </span>
                <span className={`num text-2xl leading-none font-medium ${isStop ? 'text-veto' : ''}`}>{empty ? '-' : <NumberTick value={s.pass} />}</span>
                <span className="text-xs whitespace-nowrap text-mute">{empty ? 'not reached' : dropped > 0 ? `${dropped} dropped` : 'none dropped'}</span>
                <span className="num h-4 text-[11px] text-faint">{delta === null || delta === 0 ? '' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)} vs prev`}</span>
                <span className="h-1 rounded bg-line">
                  <span className={`block h-1 rounded ${isStop ? 'bg-veto' : 'bg-accent'}`} style={{ width: `${Math.min(100, (s.pass / top) * 100)}%` }} />
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {selected && (
        <div className="card flex flex-wrap items-center gap-2 px-4 py-3">
          <span className="label mr-2">Dropped at {STAGE_LABEL[selected]}</span>
          {reasons.length === 0 ? (
            <span className="text-sm text-mute">Nothing was rejected at this stage.</span>
          ) : (
            reasons.map((g) => (
              <button key={g.code} onClick={() => onReason(reason === g.code ? null : g.code)} aria-pressed={reason === g.code} className={`rounded-md ${reason === g.code ? 'ring-1 ring-accent' : ''}`}>
                <Chip tone={g.tone}>
                  {reasonLabel(g.code)} <span className="num opacity-80">{g.count}</span>
                </Chip>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
