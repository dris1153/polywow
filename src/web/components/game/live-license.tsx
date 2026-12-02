import type { GameState } from '../../lib/game-state';

/** The live-trading licence as a small lock: gold when granted, grey with the gate progress while locked. */
export function LiveLicense({ licence }: { licence: GameState['licence'] }) {
  const progress = licence.total > 0 ? `${licence.passed}/${licence.total}` : 'no report';
  return (
    <a href="#/gate" className="flex items-center gap-2 rounded-md hover:bg-raised/60" title={licence.granted ? 'Live licence granted' : 'Live licence locked: the backtest gate has not passed'}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={licence.granted ? 'text-accent' : 'text-faint'} aria-hidden="true">
        <rect x="5" y="11" width="14" height="9" rx="2" />
        <path d={licence.granted ? 'M8 11V8a4 4 0 0 1 7.5-2' : 'M8 11V8a4 4 0 0 1 8 0v3'} />
      </svg>
      <div className="leading-tight">
        <p className="label">Live licence</p>
        <p className={`text-xs ${licence.granted ? 'text-accent' : 'text-mute'}`}>{licence.granted ? 'Granted' : `Locked · ${progress}`}</p>
      </div>
    </a>
  );
}
