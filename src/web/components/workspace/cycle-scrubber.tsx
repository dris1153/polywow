import type { KeyboardEvent } from 'react';
import { fmtDateTime } from '../../lib/format';
import { useCycleView } from '../../state/cycle-store';

const REGIME_WORD: Record<string, string> = { bull: 'uptrend', bear: 'downtrend', chop: 'chop', shock: 'shock', unknown: 'unknown' };

/** One tick per scan cycle, oldest to newest. Taller gold ticks had candidates, orange had data errors, red failed. Arrow keys step. */
export function CycleScrubber() {
  const { cycles, summary, live, select, step } = useCycleView();
  if (cycles.length === 0) return null;

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft') (e.preventDefault(), step(-1));
    if (e.key === 'ArrowRight') (e.preventDefault(), step(1));
    if (e.key === 'End') (e.preventDefault(), select(null));
  };

  return (
    <div className="flex min-w-0 items-center gap-3" role="group" aria-label="Scan cycles">
      <button onClick={() => step(-1)} aria-label="Older cycle" className="rounded px-1.5 py-1 text-mute hover:bg-raised hover:text-ink max-sm:size-11">
        ◀
      </button>
      <p className="num min-w-0 flex-1 truncate text-center text-xs text-mute sm:hidden">
        {summary ? `${fmtDateTime(summary.startedAt)} · ${REGIME_WORD[summary.regime] ?? summary.regime} · ${summary.candidates.length} cand.` : '-'}
      </p>
      <div tabIndex={0} onKeyDown={onKey} className="hidden h-9 min-w-0 flex-1 items-end gap-px overflow-hidden rounded-md px-1 sm:flex" aria-label="Cycle timeline, use left and right arrow keys">
        {cycles.map((c) => {
          const selected = c.cycleId === summary?.cycleId;
          const failed = c.status === 'failed';
          const color = failed ? 'bg-short' : c.dataErrors > 0 ? 'bg-veto' : c.candidates.length > 0 ? 'bg-accent' : 'bg-line-strong';
          const height = selected ? 'h-9' : c.candidates.length > 0 ? 'h-6' : 'h-3';
          return (
            <button
              key={c.cycleId}
              tabIndex={-1}
              onClick={() => select(c.cycleId)}
              title={`${fmtDateTime(c.startedAt)} · ${REGIME_WORD[c.regime] ?? c.regime} · ${c.candidates.length} candidate${c.candidates.length === 1 ? '' : 's'}${failed ? ' · FAILED' : c.dataErrors ? ` · ${c.dataErrors} data errors` : ''}`}
              aria-label={`Cycle ${fmtDateTime(c.startedAt)}`}
              aria-current={selected ? 'true' : undefined}
              className={`min-w-[3px] flex-1 rounded-sm transition-[height,opacity] duration-[var(--duration-base)] ${color} ${height} ${selected ? 'opacity-100 shadow-[0_0_10px_var(--color-accent)]' : 'opacity-60 hover:opacity-100'}`}
            />
          );
        })}
      </div>
      <button onClick={() => step(1)} aria-label="Newer cycle" className="rounded px-1.5 py-1 text-mute hover:bg-raised hover:text-ink max-sm:size-11">
        ▶
      </button>
      <button
        onClick={() => select(null)}
        disabled={live}
        className={`rounded-full border px-3 py-1 font-mono max-sm:min-h-11 text-[11px] tracking-wider uppercase ${live ? 'border-accent/50 bg-accent/10 text-accent' : 'border-line-strong text-mute hover:border-accent hover:text-ink'}`}
      >
        {live ? '● Live' : 'Back to live'}
      </button>
    </div>
  );
}
