import { STAGE_LABEL } from '../../lib/funnel';
import type { PairRow } from '../../lib/pairs';
import { reasonLabel } from '../../lib/reasons';
import { Chip, Empty, Panel } from '../ui';

/** Right-hand pane. The full dossier (why-trace and chart) arrives in phase 3; until then it summarises the pair and links to the pair page. */
export function DossierPlaceholder({ row }: { row: PairRow | null }) {
  if (!row) {
    return (
      <Panel title="Pair dossier">
        <Empty>Pick a pair from the list to see where it stopped and why.</Empty>
      </Panel>
    );
  }
  return (
    <Panel title="Pair dossier" right={<a href={`#/pair/${row.instId}`} className="text-xs text-accent hover:underline">Open pair page</a>}>
      <h3 className="display text-3xl leading-none">{row.instId.replace('-USDT-SWAP', '')}</h3>
      <dl className="mt-4 space-y-3 text-sm">
        <div>
          <dt className="label">Stopped at</dt>
          <dd className="mt-1">{STAGE_LABEL[row.stage]}</dd>
        </div>
        <div>
          <dt className="label">Result</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-2">
            <Chip tone={row.tone}>{reasonLabel(row.reasonCode)}</Chip>
            <span className="text-mute">{row.reasonText}</span>
          </dd>
        </div>
        {row.score !== null && (
          <div>
            <dt className="label">Rank score</dt>
            <dd className="num mt-1">{Math.round(row.score)}</dd>
          </div>
        )}
      </dl>
    </Panel>
  );
}
