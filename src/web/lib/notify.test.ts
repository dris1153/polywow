import { describe, expect, it } from 'vitest';
import { THROTTLE_MS, createNotifier, noticeForEvent, noticesForCycle, type Notice } from './notify';
import type { CycleSummary, DecisionEvent } from './types';

const notice = (id: string, kind: Notice['kind'] = 'order'): Notice => ({ id, kind, title: 't', body: 'b' });
const ev = (reasonCode: string) =>
  ({ id: 'e1', cycleId: 'c', env: 'demo', ts: 1, stage: 'manage', instId: 'ETH-USDT-SWAP', outcome: 'info', reasonCode, reasonText: 'SECRET model words', metrics: {} }) as unknown as DecisionEvent;

describe('createNotifier', () => {
  it('shows an id once', () => {
    const shown: Notice[] = [];
    let t = 0;
    const send = createNotifier((n) => shown.push(n), () => t);
    expect(send(notice('a'))).toBe(true);
    t += THROTTLE_MS * 2;
    expect(send(notice('a'))).toBe(false);
    expect(shown).toHaveLength(1);
  });

  it('allows one per kind per 5 minutes, and different kinds independently', () => {
    let t = 1_000_000;
    const send = createNotifier(() => undefined, () => t);
    expect(send(notice('a'))).toBe(true);
    expect(send(notice('b'))).toBe(false);
    expect(send(notice('c', 'halted'))).toBe(true);
    t += THROTTLE_MS;
    expect(send(notice('d'))).toBe(true);
  });

  it('does not replay a throttled notice later', () => {
    let t = 1_000_000;
    const send = createNotifier(() => undefined, () => t);
    send(notice('a'));
    send(notice('b'));
    t += THROTTLE_MS;
    expect(send(notice('b'))).toBe(false);
  });
});

describe('notice wording', () => {
  it('maps the events that matter and ignores the rest', () => {
    expect(noticeForEvent(ev('ORDER_PLACED'))).toMatchObject({ kind: 'order', body: 'ETH' });
    expect(noticeForEvent(ev('ENGINE_HALTED'))?.kind).toBe('halted');
    expect(noticeForEvent(ev('KILL_SWITCH'))?.kind).toBe('kill');
    expect(noticeForEvent(ev('CYCLE_FAILED'))?.kind).toBe('failure');
    expect(noticeForEvent(ev('RISK_OK'))).toBeNull();
  });

  it('never copies reason text into a notice', () => {
    for (const code of ['ORDER_PLACED', 'ENGINE_HALTED', 'KILL_SWITCH', 'CYCLE_FAILED']) expect(JSON.stringify(noticeForEvent(ev(code)))).not.toContain('SECRET');
  });

  it('one candidate notice per cycle, plus a failure notice when it aborted', () => {
    const cycle = { cycleId: 'c1', status: 'failed', candidates: [{ instId: 'ETH-USDT-SWAP' }, { instId: 'SOL-USDT-SWAP' }] } as unknown as CycleSummary;
    expect(noticesForCycle(cycle).map((n) => [n.kind, n.title, n.body])).toEqual([
      ['failure', 'Scan failed', 'The last scan cycle aborted.'],
      ['candidate', '2 new candidates', 'ETH, SOL'],
    ]);
    expect(noticesForCycle({ ...cycle, status: 'ok', candidates: [] } as CycleSummary)).toEqual([]);
  });
});
