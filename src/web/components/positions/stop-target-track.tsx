import { fmtPrice } from '../../lib/format';

interface Props {
  entry: number;
  stop: number;
  target: number;
  mark: number | null;
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));

/** Stop on the left, target on the right (for longs and shorts alike); the tick is the entry and the dot is where the mark is now. */
export function StopTargetTrack({ entry, stop, target, mark }: Props) {
  const span = target - stop || 1;
  const at = (p: number) => clamp((p - stop) / span) * 100;
  const toStop = mark === null ? null : (Math.abs(mark - stop) / mark) * 100;
  const toTarget = mark === null ? null : (Math.abs(target - mark) / mark) * 100;
  return (
    <div className="min-w-[9rem]">
      <div
        className="relative h-1.5 rounded-full bg-gradient-to-r from-short/70 via-line-strong to-long/70"
        role="img"
        aria-label={`Stop ${fmtPrice(stop)}, entry ${fmtPrice(entry)}, target ${fmtPrice(target)}${mark === null ? '' : `, mark ${fmtPrice(mark)}`}`}
      >
        <span className="absolute -top-0.5 h-2.5 w-px bg-ink/80" style={{ left: `${at(entry)}%` }} />
        {mark !== null && <span className="absolute -top-[3px] size-3 -translate-x-1/2 rounded-full border-2 border-bg bg-accent shadow-[0_0_8px_var(--color-accent)]" style={{ left: `${at(mark)}%` }} />}
      </div>
      {toStop !== null && toTarget !== null && (
        <p className="num mt-1.5 flex justify-between text-[11px] text-faint">
          <span>{toStop.toFixed(1)}% to stop</span>
          <span>{toTarget.toFixed(1)}% to target</span>
        </p>
      )}
    </div>
  );
}
