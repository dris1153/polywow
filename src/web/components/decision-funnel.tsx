import type { Stage } from '../../shared/decision-types';
import { STAGE_LABEL, type StageStat } from '../lib/funnel';

interface Props {
  stats: StageStat[];
  selected: Stage | null;
  scanning: boolean;
  onSelect: (stage: Stage) => void;
}

/** universe -> ... -> orders. The first stage that lets nothing through is marked: that is where this cycle stopped. */
export function DecisionFunnel({ stats, selected, scanning, onSelect }: Props) {
  const stoppedAt = stats.find((s) => s.in > 0 && s.pass === 0)?.stage;
  const top = stats[0]?.in || 1;

  return (
    <ol className="grid grid-cols-5 gap-2 xl:grid-cols-10">
      {stats.map((s, i) => {
        const empty = s.in === 0;
        const isStop = s.stage === stoppedAt;
        return (
          <li key={s.stage}>
            <button
              onClick={() => onSelect(s.stage)}
              aria-pressed={selected === s.stage}
              className={`relative flex w-full flex-col gap-1 rounded-lg border px-3 py-3 text-left transition ${
                selected === s.stage ? 'border-accent bg-raised' : 'border-line bg-panel hover:bg-raised'
              } ${empty ? 'opacity-40' : ''} ${scanning ? 'funnel-running' : ''}`}
            >
              <span className="text-xs text-mute">
                {i + 1}. {STAGE_LABEL[s.stage]}
              </span>
              <span className={`font-mono text-2xl leading-none font-semibold ${isStop ? 'text-veto' : ''}`}>{empty ? '-' : s.pass}</span>
              <span className="text-xs text-mute">{empty ? 'not reached' : `of ${s.in}${isStop ? ' - stops here' : ''}`}</span>
              <span className="mt-1 h-1 rounded bg-line">
                <span className={`block h-1 rounded ${isStop ? 'bg-veto' : 'bg-accent'}`} style={{ width: `${Math.min(100, (s.pass / top) * 100)}%` }} />
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
