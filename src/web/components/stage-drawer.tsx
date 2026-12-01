import type { Stage } from '../../shared/decision-types';
import { STAGE_LABEL, groupRejects, type StageStat } from '../lib/funnel';
import { reasonLabel } from '../lib/reasons';
import type { DecisionEvent } from '../lib/types';
import { Chip, Empty, Panel } from './ui';

const SHOWN = 14;

export function StageDrawer({ stage, stat, events, onClose }: { stage: Stage; stat: StageStat | undefined; events: DecisionEvent[]; onClose: () => void }) {
  const groups = groupRejects(events, stage);
  const rejected = groups.reduce((a, g) => a + g.count, 0);
  const worst = groups[0]?.count || 1;

  return (
    <Panel
      title={`Why not chosen: ${STAGE_LABEL[stage]}`}
      right={
        <button onClick={onClose} className="text-xs text-mute hover:text-ink">
          Close
        </button>
      }
    >
      <p className="mb-3 text-sm text-mute">
        {stat ? `${stat.pass} of ${stat.in} passed, ${rejected} rejected.` : ''} Each reason below is a check this stage ran; the counts add up to the rejects.
      </p>
      {groups.length === 0 ? (
        <Empty>Nothing was rejected at this stage in the latest cycle.</Empty>
      ) : (
        <ul className="space-y-3">
          {groups.map((g) => (
            <li key={g.code}>
              <div className="flex items-center gap-3">
                <Chip tone={g.tone}>{reasonLabel(g.code)}</Chip>
                <span className="font-mono text-sm">{g.count}</span>
                <span className="h-1.5 flex-1 rounded bg-line">
                  <span className="block h-1.5 rounded bg-reject" style={{ width: `${(g.count / worst) * 100}%` }} />
                </span>
              </div>
              {g.instIds.length > 0 && (
                <p className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-mute">
                  {g.instIds.slice(0, SHOWN).map((id) => (
                    <a key={id} href={`#/pair/${id}`} className="hover:text-accent">
                      {id.replace('-USDT-SWAP', '')}
                    </a>
                  ))}
                  {g.instIds.length > SHOWN && <span>+{g.instIds.length - SHOWN} more</span>}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
