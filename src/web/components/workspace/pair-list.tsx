import { useState } from 'react';
import { STAGE_LABEL } from '../../lib/funnel';
import type { PairFilter, PairRow } from '../../lib/pairs';
import { reasonLabel } from '../../lib/reasons';
import { EmptyFox } from '../game/empty-fox';
import { Chip } from '../ui';

const PAGE = 60;

interface Props {
  rows: PairRow[];
  total: number;
  filter: PairFilter;
  onFilter: (f: PairFilter) => void;
  selected: string | null;
  onSelect: (instId: string) => void;
}

const field = 'rounded-lg border border-line-strong bg-panel px-3 py-1.5 text-sm outline-none focus:border-accent max-sm:min-h-11';

/** Every pair of the selected cycle, furthest-in-the-funnel first. Renders in pages of 60 so a 700-pair cycle stays light. */
export function PairList({ rows, total, filter, onFilter, selected, onSelect }: Props) {
  const [shown, setShown] = useState(PAGE);
  const reasons = [...new Set(rows.map((r) => r.reasonCode))].sort();

  return (
    <section className="card min-w-0">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <h2 className="label mr-auto">
          Pairs <span className="num">{rows.length}</span>
          {rows.length !== total && <span className="num text-faint"> of {total}</span>}
        </h2>
        <input aria-label="Filter pairs" value={filter.text} onChange={(e) => (setShown(PAGE), onFilter({ ...filter, text: e.target.value }))} placeholder="Search, e.g. ETH" className={`${field} w-36 uppercase`} />
        <select aria-label="Reason" value={filter.reason ?? ''} onChange={(e) => (setShown(PAGE), onFilter({ ...filter, reason: e.target.value || null }))} className={field}>
          <option value="">All reasons</option>
          {reasons.map((code) => (
            <option key={code} value={code}>
              {reasonLabel(code)}
            </option>
          ))}
        </select>
      </header>
      {rows.length === 0 ? (
        <EmptyFox line="pairs" />
      ) : (
        <ul className="divide-y divide-line">
          {rows.slice(0, shown).map((r) => (
            <li key={r.instId}>
              <button
                onClick={() => onSelect(r.instId)}
                aria-pressed={selected === r.instId}
                className={`flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm transition-colors duration-[var(--duration-fast)] hover:bg-raised/70 ${selected === r.instId ? 'bg-raised shadow-[inset_2px_0_0_var(--color-accent)]' : ''}`}
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{r.instId.replace('-USDT-SWAP', '')}</span>
                    {r.direction && <span className={`font-mono text-[10px] uppercase ${r.direction === 'long' ? 'text-long' : 'text-short'}`}>{r.direction}</span>}
                  </span>
                  <span className="label !text-[10px]">{STAGE_LABEL[r.stage]}</span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <Chip tone={r.tone}>{reasonLabel(r.reasonCode)}</Chip>
                  <span className="num w-7 text-right text-mute">{r.score === null ? '' : Math.round(r.score)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {rows.length > shown && (
        <button onClick={() => setShown((n) => n + PAGE)} className="w-full border-t border-line px-4 py-3 text-sm text-mute hover:text-ink">
          Show {Math.min(PAGE, rows.length - shown)} more
        </button>
      )}
    </section>
  );
}
