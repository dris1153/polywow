import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_SAMPLE_NEEDED, SEVEN_DAYS_OF_CYCLES, cleanStreak, gameState, type GameInput } from './game-state';

const ok = { status: 'ok', dataErrors: 0 } as const;
const base = (over: Partial<GameInput> = {}): GameInput => ({
  gate: { allowed: false, checksPassed: 3, checksTotal: 8 },
  engine: { enabled: true, state: 'running' },
  cycles: [ok, ok, ok],
  stopRepairs24h: 0,
  ai: { keptResolved: 0, refusedResolved: 0 },
  hasFilledTrade: false,
  live: { wsUp: true, scanning: false, candidates: 0 },
  ...over,
});

describe('licence', () => {
  it('stays locked while the gate fails, with its real progress', () => {
    expect(gameState(base()).licence).toEqual({ granted: false, passed: 3, total: 8 });
  });
  it('is granted only when the gate says so', () => {
    expect(gameState(base({ gate: { allowed: true, checksPassed: 8, checksTotal: 8 } })).licence.granted).toBe(true);
    expect(gameState(base({ gate: null })).licence.granted).toBe(false);
  });
});

describe('safety shield', () => {
  it('is intact when running with no repairs, cracked on halt or a restored stop, off without the engine', () => {
    expect(gameState(base()).shield.state).toBe('intact');
    expect(gameState(base({ engine: { enabled: true, state: 'halted' } })).shield.state).toBe('cracked');
    expect(gameState(base({ stopRepairs24h: 1 })).shield.state).toBe('cracked');
    expect(gameState(base({ engine: { enabled: false } })).shield.state).toBe('off');
  });
});

describe('clean streak and badges', () => {
  it('resets at the newest failed or degraded cycle', () => {
    expect(cleanStreak([ok, ok, { status: 'failed', dataErrors: 0 }, ok, ok])).toBe(2);
    expect(cleanStreak([ok, { status: 'ok', dataErrors: 2 }])).toBe(0);
    expect(cleanStreak([])).toBe(0);
  });

  it('earns the badges from discipline milestones only', () => {
    const many = Array.from({ length: SEVEN_DAYS_OF_CYCLES }, () => ok);
    const s = gameState(base({ cycles: many, hasFilledTrade: true, ai: { keptResolved: AI_SAMPLE_NEEDED, refusedResolved: AI_SAMPLE_NEEDED } }));
    expect(s.badges.map((b) => [b.id, b.earned])).toEqual([['first-fill', true], ['seven-clean-days', true], ['ai-has-a-verdict', true]]);
    const partial = gameState(base({ ai: { keptResolved: 80, refusedResolved: 10 } })).badges.find((b) => b.id === 'ai-has-a-verdict')!;
    expect(partial).toMatchObject({ earned: false, progress: 0.2 }); // the smaller side limits it
  });
});

describe('fox mood', () => {
  it('prioritises trouble, then a halt, candidates, scanning, and otherwise sleeps', () => {
    expect(gameState(base({ live: { wsUp: false, scanning: false, candidates: 2 } })).mood).toBe('sad');
    expect(gameState(base({ cycles: [ok, { status: 'failed', dataErrors: 0 }] })).mood).toBe('sad');
    expect(gameState(base({ engine: { enabled: true, state: 'halted' } })).mood).toBe('shield');
    expect(gameState(base({ live: { wsUp: true, scanning: true, candidates: 1 } })).mood).toBe('alert');
    expect(gameState(base({ live: { wsUp: true, scanning: true, candidates: 0 } })).mood).toBe('sniffing');
    expect(gameState(base()).mood).toBe('sleeping');
  });
});

describe('the HUD never touches account results', () => {
  const dir = join(__dirname, '..', 'components', 'game');
  const files = [join(__dirname, 'game-state.ts'), join(__dirname, 'microcopy.ts'), ...readdirSync(dir).map((f) => join(dir, f))];

  it('mentions no PnL, returns, equity or win rates in its sources', () => {
    for (const file of files) {
      const code = readFileSync(file, 'utf8').split('\n').filter((l) => !l.trim().startsWith('*') && !l.trim().startsWith('//') && !l.trim().startsWith('/*')).join('\n');
      expect(code, file).not.toMatch(/pnl|netR|avgNetR|totalReturn|equity|winRate|win rate|profit/i);
    }
  });
});
