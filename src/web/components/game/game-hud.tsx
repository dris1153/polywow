import { moodLine } from '../../lib/microcopy';
import { setQuiet, useQuiet } from '../../lib/quiet-mode';
import { useGame } from '../../state/game-store';
import { CleanStreak } from './clean-streak';
import { Fox } from './fox';
import { LiveLicense } from './live-license';
import { SafetyShield } from './safety-shield';

/** Rail footer: mascot with its one-line mood, then the three discipline gauges. Quiet mode drops the mascot and the jokes. */
export function GameHud() {
  const game = useGame();
  const quiet = useQuiet();
  return (
    <section aria-label="Discipline HUD" className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex items-center gap-2.5">
        {!quiet && <Fox mood={game.mood} size={48} />}
        <p className="text-xs leading-snug text-mute" aria-live="polite">
          {moodLine(game.mood, quiet)}
        </p>
      </div>
      <LiveLicense licence={game.licence} />
      <SafetyShield shield={game.shield} />
      <CleanStreak streak={game.streak} />
      <label className="flex items-center gap-2 text-xs text-faint">
        <input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} className="accent-[var(--color-accent)]" />
        Quiet mode
      </label>
    </section>
  );
}
