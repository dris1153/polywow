import { describe, expect, it } from 'vitest';
import type { CycleSummary, DecisionEvent } from '../../shared/decision-types';
import { openDatabase } from './database';
import { DecisionEventStore } from './decision-event-store';

const counts = { in: 0, pass: 0 };
const summary = (cycleId: string, startedAt: number, env: 'demo' | 'live' = 'demo'): CycleSummary => ({
  cycleId, env, startedAt, finishedAt: startedAt + 5, regime: 'bull', regimeFacts: ['x'], status: 'ok', dataErrors: 0,
  stageCounts: { universe: counts, liquidity: counts, regime: counts, setup: counts, filter: counts, rank: counts }, candidates: [],
});
const event = (id: string, cycleId: string, ts: number, over: Partial<DecisionEvent> = {}): DecisionEvent => ({
  id, cycleId, env: 'demo', ts, stage: 'setup', instId: 'BTC-USDT-SWAP', outcome: 'reject', reasonCode: 'NO_SETUP', reasonText: 'none', metrics: { a: 1, b: null }, ...over,
});

describe('DecisionEventStore', () => {
  it('round-trips cycles and events, newest first, scoped by env', () => {
    const store = new DecisionEventStore(openDatabase(':memory:'));
    store.saveCycle(summary('c1', 1000), [event('c1-0', 'c1', 1000), event('c1-1', 'c1', 1001, { stage: 'rank', instId: 'ETH-USDT-SWAP', outcome: 'pass', reasonCode: 'RANKED' })]);
    store.saveCycle(summary('c2', 2000), [event('c2-0', 'c2', 2000)]);
    store.saveCycle(summary('c3', 3000, 'live'), [event('c3-0', 'c3', 3000, { env: 'live' })]);

    expect(store.listCycles('demo').map((c) => c.cycleId)).toEqual(['c2', 'c1']);
    expect(store.getCycle('c1')?.regime).toBe('bull');
    expect(store.getCycle('nope')).toBeNull();

    expect(store.queryEvents({ env: 'demo', cycleId: 'c1' }).map((e) => e.id)).toEqual(['c1-1', 'c1-0']);
    expect(store.queryEvents({ env: 'demo', instId: 'ETH-USDT-SWAP' })).toHaveLength(1);
    expect(store.queryEvents({ env: 'demo', stage: 'rank', outcome: 'pass' })[0]!.metrics).toEqual({ a: 1, b: null });
    expect(store.queryEvents({ env: 'demo' }).some((e) => e.env === 'live')).toBe(false);
    expect(store.queryEvents({ env: 'demo', before: 1001 }).map((e) => e.id)).toEqual(['c1-0']);
    expect(store.queryEvents({ env: 'demo', limit: 1 })).toHaveLength(1);
  });

  it('pages through events that share a millisecond without losing any', () => {
    const store = new DecisionEventStore(openDatabase(':memory:'));
    const same = Array.from({ length: 12 }, (_, i) => event(`c1-${String(i).padStart(5, '0')}`, 'c1', 1000));
    store.saveCycle(summary('c1', 1000), same);

    const seen: string[] = [];
    let page = store.queryEvents({ env: 'demo', limit: 5 });
    while (page.length > 0) {
      seen.push(...page.map((e) => e.id));
      const last = page.at(-1)!;
      page = store.queryEvents({ env: 'demo', limit: 5, before: last.ts, beforeId: last.id });
    }
    expect(seen).toHaveLength(12);
    expect(new Set(seen).size).toBe(12);
  });

  it('returns a whole large cycle when asked for it', () => {
    const store = new DecisionEventStore(openDatabase(':memory:'));
    store.saveCycle(summary('big', 1000), Array.from({ length: 700 }, (_, i) => event(`big-${String(i).padStart(5, '0')}`, 'big', 1000 + i)));
    expect(store.queryEvents({ env: 'demo', cycleId: 'big', limit: 5000 })).toHaveLength(700);
  });

  it('saves a cycle atomically: a duplicate event id rolls the whole cycle back', () => {
    const store = new DecisionEventStore(openDatabase(':memory:'));
    expect(() => store.saveCycle(summary('c1', 1000), [event('dup', 'c1', 1000), event('dup', 'c1', 1001)])).toThrow();
    expect(store.getCycle('c1')).toBeNull();
    expect(store.queryEvents({ env: 'demo' })).toEqual([]);
  });

  it('prunes events and cycles older than the retention window', () => {
    const store = new DecisionEventStore(openDatabase(':memory:'));
    const now = 100 * 86_400_000;
    store.saveCycle(summary('old', now - 40 * 86_400_000), [event('old-0', 'old', now - 40 * 86_400_000)]);
    store.saveCycle(summary('new', now - 1000), [event('new-0', 'new', now - 1000)]);
    expect(store.prune(now)).toBe(1);
    expect(store.listCycles('demo').map((c) => c.cycleId)).toEqual(['new']);
    expect(store.queryEvents({ env: 'demo' }).map((e) => e.id)).toEqual(['new-0']);
  });
});
