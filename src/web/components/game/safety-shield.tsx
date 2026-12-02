import type { GameState } from '../../lib/game-state';

const TONE = { intact: 'text-long', cracked: 'text-short', off: 'text-faint' } as const;
const WORD = { intact: 'Intact', cracked: 'Cracked', off: 'Off' } as const;

/** Intact while the engine is not halted and no stop had to be restored in the last day. */
export function SafetyShield({ shield }: { shield: GameState['shield'] }) {
  return (
    <div className="flex items-center gap-2" title={shield.reason}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={TONE[shield.state]} aria-hidden="true">
        <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" />
        {shield.state === 'intact' && <path d="m9 12 2 2 4-4" />}
        {shield.state === 'cracked' && <path d="m12 7-2 4h3l-2 5" />}
      </svg>
      <div className="leading-tight">
        <p className="label">Safety shield</p>
        <p className={`text-xs ${TONE[shield.state]}`}>{WORD[shield.state]}</p>
      </div>
    </div>
  );
}
