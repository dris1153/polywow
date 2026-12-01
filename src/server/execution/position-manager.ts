import type { DecisionEvent } from '../../shared/decision-types';
import type { Trade, TradeStore } from '../db/trade-store';
import { optNum, type Instrument, type Position, type Raw } from '../okx/okx-types';
import type { ExecutionPort, MakeEvent } from './execution-port';
import { ENTRY_VALID_BARS, toTick } from './order-executor';

const HOUR_MS = 3_600_000;
/** Same exit rules as the backtest fill model. */
export const TIME_STOP_BARS = 48;
const UNKNOWN_ORDER_GRACE_MS = 120_000;
const EXIT_MATCH = 0.003;

export interface ManagerDeps {
  port: ExecutionPort;
  store: TradeStore;
  make: MakeEvent;
  now?: () => number;
}

const hasStop = (a: Raw) => a.state === 'live' && a.slTriggerPx !== '' && a.slTriggerPx != null;
const isLong = (t: Trade) => t.direction === 'long';

/**
 * Brings local trades in line with the exchange and manages open ones: entry fills and expiry, a missing exchange-side stop
 * (placed again, or the position closed), break-even at +1R and the 48-bar time stop. Safe to run as often as you like; it is also the reconciler.
 */
export class PositionManager {
  private readonly now: () => number;

  constructor(private readonly deps: ManagerDeps) {
    this.now = deps.now ?? Date.now;
  }

  async tick(): Promise<DecisionEvent[]> {
    const { port, store } = this.deps;
    await this.fillMissingPnl();
    const active = store.active(port.env);
    if (active.length === 0) return [];
    const [positions, algos, specs] = await Promise.all([port.positions(), port.algos(), port.specs()]);
    const events: DecisionEvent[] = [];
    for (const trade of active) {
      try {
        events.push(...(trade.status === 'pending' ? await this.syncPending(trade) : await this.manageOpen(trade, positions, algos, specs.get(trade.instId))));
      } catch (err) {
        events.push(this.deps.make(trade.cycleId, 'manage', trade.instId, 'error', 'ORDER_REJECTED', `Managing the trade failed: ${err instanceof Error ? err.message : String(err)}`));
      }
    }
    return events;
  }

  /** positions-history can lag the exit by a moment: look again for recently closed trades that have no PnL yet. */
  private async fillMissingPnl(): Promise<void> {
    const { port, store } = this.deps;
    for (const t of store.closedWithoutPnl(port.env, this.now() - HOUR_MS)) {
      const closed = await port.lastClosed(t.instId, t.createdAt).catch(() => null);
      if (closed) store.update(t.id, { closePx: closed.closePx, pnlUsd: closed.pnlUsd });
    }
  }

  private async syncPending(t: Trade): Promise<DecisionEvent[]> {
    const { port, store, make } = this.deps;
    const now = this.now();
    const order = await port.order({ instId: t.instId, clOrdId: t.clOrdId });
    if (!order) {
      if (now - t.createdAt < UNKNOWN_ORDER_GRACE_MS) return [];
      store.update(t.id, { status: 'failed', closedAt: now, note: 'order unknown to OKX' });
      return [make(t.cycleId, 'execution', t.instId, 'reject', 'ORDER_REJECTED', 'The entry order never reached OKX')];
    }
    const filled = optNum(order.accFillSz) ?? 0;
    const state = String(order.state);
    if (state === 'live' || state === 'partially_filled') {
      if (now >= t.expiresAt) await port.cancel({ instId: t.instId, clOrdId: t.clOrdId }).catch(() => undefined); // the final state is read next tick
      return [];
    }
    if (filled > 0) {
      store.update(t.id, { status: 'open', fillPx: optNum(order.avgPx), fillSz: filled, filledAt: optNum(order.fillTime) ?? now, ordId: String(order.ordId) });
      return [make(t.cycleId, 'execution', t.instId, 'pass', 'ORDER_FILLED', `${t.direction} ${filled} contracts filled at ${order.avgPx}`, { fillPx: optNum(order.avgPx), fillSz: filled })];
    }
    store.update(t.id, { status: 'expired', closedAt: now, note: `order ${state}` });
    return [make(t.cycleId, 'execution', t.instId, 'reject', 'ORDER_EXPIRED', `The entry did not fill within ${ENTRY_VALID_BARS} bars (${state}); not chasing`)];
  }

  private async manageOpen(t: Trade, positions: Position[], algos: Raw[], spec: Instrument | undefined): Promise<DecisionEvent[]> {
    const { port, store, make } = this.deps;
    const now = this.now();
    const pos = positions.find((p) => p.instId === t.instId && p.pos !== 0 && p.pos > 0 === isLong(t));
    if (!pos) return this.closeOut(t);

    const events: DecisionEvent[] = [];
    const myAlgos = algos.filter((a) => a.instId === t.instId);
    const stopAlgo = myAlgos.find(hasStop);
    const tick = spec?.tickSz ?? 0.0001;
    const closeSide = isLong(t) ? 'sell' : 'buy';

    if (!stopAlgo) {
      // A position without an exchange-side stop is never acceptable: restore it from the plan, or flatten.
      const stop = t.beMoved ? t.entry : t.stopLoss;
      try {
        await port.placeAlgo({
          instId: t.instId, tdMode: 'isolated', side: closeSide, ordType: 'oco', sz: String(Math.abs(pos.pos)), reduceOnly: true,
          slTriggerPx: toTick(stop, tick, isLong(t) ? 'down' : 'up'), slOrdPx: '-1', slTriggerPxType: 'mark', tpTriggerPx: toTick(t.takeProfit, tick), tpOrdPx: '-1', tpTriggerPxType: 'mark',
        });
        events.push(make(t.cycleId, 'manage', t.instId, 'error', 'SL_MISSING_FIXED', `Position had no exchange-side stop; placed stop ${stop} and target ${t.takeProfit}`));
      } catch (err) {
        await this.close(t, 'NO_STOP');
        events.push(make(t.cycleId, 'manage', t.instId, 'error', 'SL_MISSING_FIXED', `No stop could be placed (${err instanceof Error ? err.message : String(err)}); position closed`));
      }
      return events;
    }

    const risk = Math.abs(t.entry - t.stopLoss);
    const mark = pos.markPx;
    if (!t.beMoved && mark !== null && (isLong(t) ? mark >= t.entry + risk : mark <= t.entry - risk)) {
      await port.amendAlgo({ instId: t.instId, algoId: stopAlgo.algoId, newSlTriggerPx: toTick(t.entry, tick), newSlOrdPx: '-1', newSlTriggerPxType: 'mark' });
      store.update(t.id, { beMoved: true });
      events.push(make(t.cycleId, 'manage', t.instId, 'info', 'BE_MOVED', `+1R reached (mark ${mark}); stop moved to the entry ${t.entry}`));
    } else if (t.filledAt !== null && now - t.filledAt >= TIME_STOP_BARS * HOUR_MS) {
      await this.close(t, 'TIME'); // repeated every tick until the position is gone
      if (t.closeReason === null) events.push(make(t.cycleId, 'manage', t.instId, 'info', 'TIME_STOP', `Open for ${TIME_STOP_BARS} bars; closing at market`));
    }
    return events;
  }

  private async close(t: Trade, reason: string): Promise<void> {
    this.deps.store.update(t.id, { closeReason: reason });
    await this.deps.port.closePosition(t.instId);
  }

  /** The position is gone: record how it ended. */
  private async closeOut(t: Trade): Promise<DecisionEvent[]> {
    const { port, store, make } = this.deps;
    const closed = await port.lastClosed(t.instId, t.createdAt).catch(() => null);
    const near = (a: number, b: number) => Math.abs(a - b) / t.entry < EXIT_MATCH;
    const reason = t.closeReason ?? (closed ? (near(closed.closePx, t.takeProfit) ? 'TP' : near(closed.closePx, t.beMoved ? t.entry : t.stopLoss) ? (t.beMoved ? 'BE' : 'SL') : 'EXCHANGE') : 'EXCHANGE');
    store.update(t.id, { status: 'closed', closedAt: this.now(), closePx: closed?.closePx ?? null, pnlUsd: closed?.pnlUsd ?? null, closeReason: reason });
    return [make(t.cycleId, 'manage', t.instId, 'info', 'POSITION_CLOSED', `Closed by ${reason}${closed ? `: ${closed.pnlUsd.toFixed(2)} USDT after fees` : ''}`, { reason, pnlUsd: closed?.pnlUsd ?? null, closePx: closed?.closePx ?? null })];
  }
}
