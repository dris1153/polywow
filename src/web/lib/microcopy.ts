import type { FoxMood } from './game-state';

/** One line per mood: the witty version, and the plain one shown in Quiet mode. */
const LINES: Record<FoxMood, { fun: string; plain: string }> = {
  sleeping: { fun: 'Nothing worth waking up for.', plain: 'No candidates right now.' },
  sniffing: { fun: 'Sniffing around the order books…', plain: 'Scanning the market.' },
  alert: { fun: 'Ears up: something passed the filters.', plain: 'Candidates passed the filters.' },
  shield: { fun: 'Shield up. The engine is halted until you say so.', plain: 'The engine is halted.' },
  sad: { fun: 'The data feed is having a moment. Trading is on hold.', plain: 'Data or scan problem. No new entries.' },
};

export const moodLine = (mood: FoxMood, quiet: boolean): string => (quiet ? LINES[mood].plain : LINES[mood].fun);

const EMPTY = {
  pairs: { fun: 'No pair matches. The fox checked twice.', plain: 'No pair matches these filters.' },
  log: { fun: 'No events yet. Quiet shift.', plain: 'No events yet.' },
  trades: { fun: 'The engine has not traded yet. Patience is a position too.', plain: 'The engine has not traded yet.' },
};

export const emptyLine = (key: keyof typeof EMPTY, quiet: boolean): string => (quiet ? EMPTY[key].plain : EMPTY[key].fun);
