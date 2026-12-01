import type { DecisionEvent, Stage } from '../../shared/decision-types';

const OVERRIDES: Record<string, string> = {
  JEV_OK: 'Jev screen passed',
  JEV_REJECT: 'Jev screen rejected',
  LLM_APPROVE: 'LLM approved',
  LLM_REDUCE: 'LLM: half size',
  LLM_VETO: 'LLM veto',
  SL_BEYOND_LIQUIDATION: 'Stop too far (liquidation)',
  SL_MISSING_FIXED: 'Missing stop restored',
  TRADING_HALTED: 'Trading halted',
  NOT_TOP_N: 'Outside top N',
  NOT_TOP_VOLUME: 'Outside top volume',
};

/** `LOW_VOLUME` -> "Low volume"; a few codes read better with a hand-written label. */
export function reasonLabel(code: string): string {
  if (OVERRIDES[code]) return OVERRIDES[code];
  const words = code.toLowerCase().split('_').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type Tone = 'pass' | 'reject' | 'veto' | 'error' | 'info';

const AI_STAGES: Stage[] = ['jev', 'llm'];

/** Colour family of an event: AI refusals are amber so they stand apart from plain filter rejects. */
export function toneOf(e: Pick<DecisionEvent, 'outcome' | 'stage'>): Tone {
  if (e.outcome === 'pass') return 'pass';
  if (e.outcome === 'error') return 'error';
  if (e.outcome === 'info') return 'info';
  return AI_STAGES.includes(e.stage) ? 'veto' : 'reject';
}

export const TONE_CLASS: Record<Tone, string> = {
  pass: 'bg-long/15 text-long',
  reject: 'bg-reject/20 text-mute',
  veto: 'bg-veto/15 text-veto',
  error: 'bg-short/15 text-short',
  info: 'bg-raised text-mute',
};
