import { fmtDateTime } from '../lib/format';
import { reasonLabel, toneOf } from '../lib/reasons';
import type { DecisionEvent } from '../lib/types';
import { Chip, Empty } from './ui';

/** Newest-first list of decisions. `showInst` is off on a pair page where the instrument is the same on every row. */
export function EventFeed({ events, showInst = true }: { events: DecisionEvent[]; showInst?: boolean }) {
  if (events.length === 0) return <Empty>No events yet.</Empty>;
  if (!showInst) {
    // Narrow column (pair page): time, stage and reason on one line, the explanation under it.
    return (
      <ul className="divide-y divide-line text-sm">
        {events.map((e) => (
          <li key={e.id} className="py-2">
            <div className="flex items-center gap-2">
              <time className="font-mono text-xs text-mute">{fmtDateTime(e.ts)}</time>
              <span className="text-xs text-mute uppercase">{e.stage}</span>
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
      {events.map((e) => (
        <li key={e.id} className="grid grid-cols-[6.5rem_4.5rem_1fr] items-baseline gap-x-3 py-1.5 sm:grid-cols-[6.5rem_4.5rem_8rem_12rem_1fr]">
          <time className="font-mono text-xs text-mute">{fmtDateTime(e.ts)}</time>
          <span className="text-xs text-mute uppercase">{e.stage}</span>
          {e.instId ? (
            <a href={`#/pair/${e.instId}`} className="hidden truncate hover:text-accent sm:block">
              {e.instId.replace('-USDT-SWAP', '')}
            </a>
          ) : (
            <span className="hidden text-mute sm:block">-</span>
          )}
          <span className="hidden sm:block">
            <Chip tone={toneOf(e)}>{reasonLabel(e.reasonCode)}</Chip>
          </span>
          <span className="truncate text-mute" title={e.reasonText}>
            {e.reasonText}
          </span>
        </li>
      ))}
    </ul>
  );
}
