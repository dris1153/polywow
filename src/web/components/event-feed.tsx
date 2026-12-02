import { fmtDateTime } from '../lib/format';
import { reasonLabel, toneOf } from '../lib/reasons';
import type { DecisionEvent } from '../lib/types';
import { EmptyFox } from './game/empty-fox';
import { Chip } from './ui';

interface Props {
  events: DecisionEvent[];
  /** Off on a pair dossier, where the instrument is the same on every row. */
  showInst?: boolean;
  /** Link to the scan cycle an event belongs to, or null when that cycle is not browsable (engine and kill events have none). */
  cycleHref?: (cycleId: string) => string | null;
}

/** Newest-first list of decisions. */
export function EventFeed({ events, showInst = true, cycleHref }: Props) {
  if (events.length === 0) return <EmptyFox line="log" />;
  if (!showInst) {
    // Narrow column (dossier): time, stage and reason on one line, the explanation under it.
    return (
      <ul className="divide-y divide-line text-sm">
        {events.map((e) => (
          <li key={e.id} className="py-2">
            <div className="flex items-center gap-2">
              <time className="num text-xs text-mute">{fmtDateTime(e.ts)}</time>
              <span className="label">{e.stage}</span>
              <Chip tone={toneOf(e)}>{reasonLabel(e.reasonCode)}</Chip>
            </div>
            <p className="mt-0.5 truncate text-xs text-mute" title={e.reasonText}>
              {e.reasonText}
            </p>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="divide-y divide-line text-sm">
      {events.map((e) => {
        const href = cycleHref?.(e.cycleId) ?? null;
        return (
          <li key={e.id} className="grid grid-cols-[6.5rem_4.5rem_1fr] items-baseline gap-x-3 py-1.5 transition-colors hover:bg-raised/40 sm:grid-cols-[6.5rem_4.5rem_6rem_12rem_1fr_2rem]">
            <time className="num text-xs text-mute">{fmtDateTime(e.ts)}</time>
            <span className="label">{e.stage}</span>
            {e.instId ? (
              <a href={`#/?pair=${e.instId}`} className="hidden truncate hover:text-accent sm:block">
                {e.instId.replace('-USDT-SWAP', '')}
              </a>
            ) : (
              <span className="hidden text-faint sm:block">-</span>
            )}
            <span className="hidden sm:block">
              <Chip tone={toneOf(e)}>{reasonLabel(e.reasonCode)}</Chip>
            </span>
            <span className="truncate text-mute" title={e.reasonText}>
              {e.reasonText}
            </span>
            <span className="hidden text-right sm:block">
              {href && (
                <a href={href} title="Open this scan cycle" aria-label="Open this scan cycle" className="text-faint hover:text-accent">
                  ›
                </a>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
