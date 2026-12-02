import type { Badge } from '../../lib/game-state';
import { Meter } from '../meter';
import { Panel } from '../ui';

/** Discipline milestones. Earned ones turn gold; the others show how far along they are. */
export function Badges({ badges }: { badges: Badge[] }) {
  return (
    <Panel title="Discipline badges">
      <ul className="grid gap-4 md:grid-cols-3">
        {badges.map((b) => (
          <li key={b.id} className={`rounded-lg border p-3 ${b.earned ? 'border-accent/50 shadow-[var(--shadow-glow)]' : 'border-line'}`}>
            <p className={`text-sm font-medium ${b.earned ? 'text-accent' : 'text-ink'}`}>
              {b.earned ? '★ ' : ''}
              {b.label}
            </p>
            <p className="mt-0.5 mb-3 text-xs text-mute">{b.detail}</p>
            <Meter label={b.earned ? 'Earned' : 'Progress'} value={b.progress} valueText={`${Math.round(b.progress * 100)}%`} tone={b.earned ? 'accent' : 'veto'} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}
