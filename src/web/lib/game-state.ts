/**
 * Game HUD state. It rewards discipline and safety only: nothing in here may read account results (PnL, returns, equity, win rates).
 * The input type has no such field on purpose, and a test greps the HUD sources for them.
 */
export type FoxMood = 'sleeping' | 'sniffing' | 'alert' | 'shield' | 'sad';

export interface GameInput {
  gate: { allowed: boolean; checksPassed: number; checksTotal: number } | null;
  engine: { enabled: boolean; state?: 'running' | 'paused' | 'halted' } | null;
  /** Scan cycles, oldest first. */
  cycles: { status: 'ok' | 'failed'; dataErrors: number }[];
  /** Missing-stop repairs (SL_MISSING_FIXED events) in the last 24 hours. */
  stopRepairs24h: number;
  /** Shadow-trade sample sizes only (how many hypothetical trades have played out), never their results. */
  ai: { keptResolved: number; refusedResolved: number };
  /** True once the engine has opened at least one trade. */
  hasFilledTrade: boolean;
  live: { wsUp: boolean; scanning: boolean; candidates: number };
}

export interface Badge {
  id: 'first-fill' | 'seven-clean-days' | 'ai-has-a-verdict';
  label: string;
  detail: string;
  earned: boolean;
  /** 0..1 progress toward earning it. */
  progress: number;
}

export interface GameState {
  licence: { granted: boolean; passed: number; total: number };
  shield: { state: 'intact' | 'cracked' | 'off'; reason: string };
  streak: number;
  badges: Badge[];
  mood: FoxMood;
}

export const SEVEN_DAYS_OF_CYCLES = 7 * 24;
export const AI_SAMPLE_NEEDED = 50;

/** Consecutive newest cycles that ran clean (status ok, no data errors). */
export function cleanStreak(cycles: GameInput['cycles']): number {
  let n = 0;
  for (let i = cycles.length - 1; i >= 0; i--) {
    const c = cycles[i]!;
    if (c.status !== 'ok' || c.dataErrors > 0) break;
    n++;
  }
  return n;
}

function shieldOf(i: GameInput): GameState['shield'] {
  if (!i.engine?.enabled) return { state: 'off', reason: 'The execution engine is off' };
  if (i.engine.state === 'halted') return { state: 'cracked', reason: 'The engine is halted' };
  if (i.stopRepairs24h > 0) return { state: 'cracked', reason: `${i.stopRepairs24h} missing stop(s) had to be restored in the last 24 h` };
  return { state: 'intact', reason: 'No halt, every stop on the exchange' };
}

function moodOf(i: GameInput, shield: GameState['shield']): FoxMood {
  const lastFailed = i.cycles.at(-1)?.status === 'failed';
  if (!i.live.wsUp || lastFailed) return 'sad';
  if (shield.state === 'cracked' && i.engine?.state === 'halted') return 'shield';
  if (i.live.candidates > 0) return 'alert';
  if (i.live.scanning) return 'sniffing';
  return 'sleeping';
}

export function gameState(i: GameInput): GameState {
  const streak = cleanStreak(i.cycles);
  const shield = shieldOf(i);
  const aiProgress = Math.min(i.ai.keptResolved, i.ai.refusedResolved) / AI_SAMPLE_NEEDED;
  return {
    licence: { granted: i.gate?.allowed ?? false, passed: i.gate?.checksPassed ?? 0, total: i.gate?.checksTotal ?? 0 },
    shield,
    streak,
    mood: moodOf(i, shield),
    badges: [
      { id: 'first-fill', label: 'First demo fill', detail: 'The engine opened its first trade', earned: i.hasFilledTrade, progress: i.hasFilledTrade ? 1 : 0 },
      { id: 'seven-clean-days', label: '7 clean days', detail: `${SEVEN_DAYS_OF_CYCLES} scan cycles in a row without errors`, earned: streak >= SEVEN_DAYS_OF_CYCLES, progress: Math.min(1, streak / SEVEN_DAYS_OF_CYCLES) },
      { id: 'ai-has-a-verdict', label: 'Enough data to judge the AI', detail: `${AI_SAMPLE_NEEDED} resolved shadow trades on each side`, earned: aiProgress >= 1, progress: Math.min(1, aiProgress) },
    ],
  };
}
