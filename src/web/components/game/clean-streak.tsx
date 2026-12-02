import { NumberTick } from '../number-tick';

/** Consecutive scan cycles that ran with no failure and no data errors. */
export function CleanStreak({ streak }: { streak: number }) {
  return (
    <div className="flex items-center gap-2" title="Consecutive scan cycles without failures or data errors">
      <span className="num w-[18px] text-center text-lg leading-none text-accent">
        <NumberTick value={streak} />
      </span>
      <div className="leading-tight">
        <p className="label">Clean cycles</p>
        <p className="text-xs text-mute">in a row</p>
      </div>
    </div>
  );
}
