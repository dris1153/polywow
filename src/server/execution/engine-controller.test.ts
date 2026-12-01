import { describe, expect, it } from 'vitest';
import type { AiReview, Candidate, CycleSummary, DecisionEvent } from '../../shared/decision-types';
import { candidate } from '../ai/ai-test-helpers';
import { openDatabase } from '../db/database';
import { TradeStore } from '../db/trade-store';
import { CONFIRM_TTL_MS, EngineController } from './engine-controller';
import { FakeExchange } from './execution-fake';

const DAY = 86_400_000;
const T = Date.UTC(2026, 11, 2, 10);
const limits = { maxPositions: 3, dailyLossPct: 3, drawdownPct: 10 };

function setup(over: { switchEnv?: (env: 'demo' | 'live') => Promise<unknown>; sleep?: (ms: number) => Promise<void> } = {}) {
  const clock = { t: T + 3_600_000 + 10_000 };
  const ex = new FakeExchange(() => clock.t);
  const store = new TradeStore(openDatabase(':memory:'));
  const events: DecisionEvent[] = [];
  const controller = new EngineController({ port: () => ex, store, limits, emit: (b) => events.push(...b), now: () => clock.t, sleep: async () => undefined, ...over });
  return { clock, ex, store, events, controller };
}

const cand = (instId: string, over: Partial<Candidate> = {}) => candidate({ instId, candleTs: T, ...over });
function summary(entries: [Candidate, AiReview['decision'], number][], cycleId = 'c1'): CycleSummary {
  return {
    cycleId, env: 'demo', startedAt: T, finishedAt: T, regime: 'bull', regimeFacts: [], status: 'ok', dataErrors: 0, stageCounts: {} as CycleSummary['stageCounts'], candidates: entries.map(([c]) => c),
    aiReviews: entries.map(([c, decision, sizeMultiplier]): AiReview => ({ instId: c.instId, direction: c.direction, decision, sizeMultiplier, stage: 'llm', reasonCode: 'LLM_APPROVE' })),
  };
}
const codes = (events: DecisionEvent[]) => events.map((e) => e.reasonCode);

describe('EngineController: entries', () => {
  it('starts paused and places nothing until resumed', async () => {
    const { controller, ex, events } = setup();
    expect(controller.state).toBe('paused');
    await controller.onCandidates(summary([[cand('ETH-USDT-SWAP'), 'approve', 1]]));
    expect(ex.placed).toHaveLength(0);
    expect(codes(events)).toEqual(['ENGINE_PAUSED']);
  });

  it('enters approved candidates at full size and reduced ones at half, and skips rejected ones', async () => {
    const { controller, ex, events } = setup();
    controller.resume();
    await controller.onCandidates(summary([[cand('ETH-USDT-SWAP'), 'approve', 1], [cand('BTC-USDT-SWAP'), 'reduce', 0.5], [cand('SOL-USDT-SWAP'), 'reject', 0]]));
    expect(ex.placed.map((p) => [p.instId, p.sz])).toEqual([['ETH-USDT-SWAP', '50'], ['BTC-USDT-SWAP', '25']]);
    expect(codes(events.filter((e) => e.stage !== 'manage'))).toEqual(['RISK_OK', 'ORDER_PLACED', 'RISK_OK', 'ORDER_PLACED']);
  });

  it('rejects an entry the risk rules forbid, with the rule as the reason', async () => {
    const { controller, ex, events } = setup();
    controller.resume();
    ex.availBal = 500;
    await controller.onCandidates(summary([[cand('ETH-USDT-SWAP'), 'approve', 1]]));
    expect(ex.placed).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({ stage: 'risk', outcome: 'reject', reasonCode: 'INSUFFICIENT_MARGIN' });
  });

  it('never double-enters the same signal when the cycle is replayed', async () => {
    const { controller, ex } = setup();
    controller.resume();
    const s = summary([[cand('ETH-USDT-SWAP'), 'approve', 1]]);
    await controller.onCandidates(s);
    await controller.onCandidates({ ...s, cycleId: 'c2' });
    expect(ex.placed).toHaveLength(1);
  });

  it('counts positions on the exchange toward the position limit', async () => {
    const { controller, ex, events } = setup();
    controller.resume();
    ex.held = ['A', 'B', 'C'].map((s) => ({ ...ex.held[0], instId: `${s}-USDT-SWAP`, pos: 1, markPx: 1, avgPx: 1 }) as never);
    await controller.onCandidates(summary([[cand('ETH-USDT-SWAP'), 'approve', 1]]));
    expect(events.at(-1)).toMatchObject({ outcome: 'reject', reasonCode: 'PORTFOLIO_FULL' });
  });
});

describe('EngineController: manual confirm', () => {
  it('holds candidates until approved, rejected or timed out', async () => {
    const { controller, ex, events, clock } = setup();
    controller.resume();
    controller.setConfirmMode(true);
    await controller.onCandidates(summary([[cand('ETH-USDT-SWAP'), 'approve', 1], [cand('BTC-USDT-SWAP'), 'approve', 1], [cand('SOL-USDT-SWAP'), 'approve', 1]]));
    expect(ex.placed).toHaveLength(0);
    expect(controller.status().awaiting).toHaveLength(3);

    expect(await controller.approve('c1:ETH-USDT-SWAP')).toBe(true);
    expect(ex.placed.map((p) => p.instId)).toEqual(['ETH-USDT-SWAP']);
    expect(controller.reject('c1:BTC-USDT-SWAP')).toBe(true);
    clock.t += CONFIRM_TTL_MS;
    await controller.tick();
    expect(codes(events)).toEqual(expect.arrayContaining(['AWAITING_CONFIRM', 'CONFIRM_REJECTED', 'CONFIRM_TIMEOUT']));
    expect(await controller.approve('c1:SOL-USDT-SWAP')).toBe(false);
    expect(ex.placed).toHaveLength(1);
  });
});

describe('EngineController: halts', () => {
  it('halts on the daily loss limit, blocks entries, and resumes by itself on the next UTC day', async () => {
    const { controller, ex, clock, events } = setup();
    controller.resume();
    await controller.tick(); // day-start snapshot: 10000
    ex.equity = 9_600;
    clock.t += 6 * 60_000;
    await controller.tick();
    expect(controller.state).toBe('halted');
    expect(events.some((e) => e.reasonCode === 'ENGINE_HALTED' && e.reasonText.startsWith('Daily loss'))).toBe(true);

    await controller.onCandidates(summary([[cand('ETH-USDT-SWAP'), 'approve', 1]]));
    expect(events.at(-1)).toMatchObject({ reasonCode: 'TRADING_HALTED' });
    expect(ex.placed).toHaveLength(0);

    clock.t = Math.floor(clock.t / DAY) * DAY + DAY + 60_000;
    await controller.tick();
    expect(controller.state).toBe('running');
  });

  it('halts on drawdown until a manual resume, which restarts the peak', async () => {
    const { controller, ex, store, clock } = setup();
    controller.resume();
    store.saveEquity('demo', clock.t - 2 * DAY, 12_000); // an earlier peak
    ex.equity = 10_500;
    await controller.tick();
    expect(controller.state).toBe('halted');
    clock.t += DAY; // a new day does not lift a drawdown halt
    await controller.tick();
    expect(controller.state).toBe('halted');
    controller.resume();
    clock.t += 6 * 60_000;
    await controller.tick();
    expect(controller.state).toBe('running');
  });
});

describe('EngineController: kill, environment, boot', () => {
  it('needs the exact confirmation, then cancels pending entries, closes positions and halts', async () => {
    const { controller, ex, store } = setup();
    controller.resume();
    await controller.onCandidates(summary([[cand('ETH-USDT-SWAP'), 'approve', 1], [cand('BTC-USDT-SWAP'), 'approve', 1]]));
    ex.fill([...ex.orders.keys()][0]!, 100);
    await controller.tick();
    expect(await controller.kill('yes')).toEqual({ ok: false });
    expect(store.active('demo')).toHaveLength(2);

    expect(await controller.kill('KILL')).toEqual({ ok: true, flat: true });
    expect(ex.closed).toEqual(['ETH-USDT-SWAP']);
    expect(ex.cancelled).toHaveLength(1);
    expect(store.active('demo')).toHaveLength(0);
    expect(controller.state).toBe('halted');
  });

  it('keeps retrying a kill that cannot close, and reports it as not flat', async () => {
    let sleeps = 0;
    let advance = () => {};
    const { controller, ex, clock } = setup({ sleep: async () => void (sleeps++, advance()) });
    advance = () => (clock.t += 30_000);
    controller.resume();
    await controller.onCandidates(summary([[cand('ETH-USDT-SWAP'), 'approve', 1]]));
    ex.fill([...ex.orders.keys()][0]!, 100);
    await controller.tick();
    ex.failClose = true;
    expect(await controller.kill('KILL')).toEqual({ ok: true, flat: false });
    expect(sleeps).toBeGreaterThan(1);
  });

  it('switches environment only when paused with nothing in flight', async () => {
    const calls: string[] = [];
    const { controller } = setup({ switchEnv: async (env) => void calls.push(env) });
    controller.resume();
    expect(await controller.switchEnv('live')).toMatchObject({ ok: false, reason: 'Pause the engine first' });
    await controller.onCandidates(summary([[cand('ETH-USDT-SWAP'), 'approve', 1]]));
    controller.pause();
    expect(await controller.switchEnv('live')).toMatchObject({ ok: false, reason: 'Trades are still open or pending' });
    expect(await controller.kill('KILL')).toMatchObject({ ok: true, flat: true });
    expect(await controller.switchEnv('live')).toEqual({ ok: true });
    expect(calls).toEqual(['live']);
  });

  it('reports why the hub refused a switch', async () => {
    const { controller } = setup({ switchEnv: async () => Promise.reject(new Error('Live trading is blocked: no passing backtest')) });
    expect(await controller.switchEnv('live')).toEqual({ ok: false, reason: 'Live trading is blocked: no passing backtest' });
  });

  it('sets net position mode at boot only when nothing is open, otherwise halts', async () => {
    const idle = setup();
    idle.ex.mode = 'long_short_mode';
    await idle.controller.start();
    expect(idle.ex.netModeSet).toBe(true);

    const busy = setup();
    busy.ex.mode = 'long_short_mode';
    busy.ex.held = [{ instId: 'X-USDT-SWAP', pos: 1 } as never];
    await busy.controller.start();
    expect(busy.ex.netModeSet).toBe(false);
    expect(busy.controller.state).toBe('halted');
  });
});
