import type { Candidate } from '../../shared/decision-types';
import type { TradeStore, Trade } from '../db/trade-store';
import { OkxAmbiguousError } from '../okx/okx-rest-client';
import type { Instrument } from '../okx/okx-types';
import { decimalsOf } from '../risk/position-sizer';
import { entryClientOrderId } from './client-order-id';
import type { ExecutionPort } from './execution-port';

const HOUR_MS = 3_600_000;
/** Same fill model as the backtest: a post-only entry that has not filled within 2 bars is cancelled, never chased. */
export const ENTRY_VALID_BARS = 2;

export interface EntryPlan {
  candidate: Candidate;
  cycleId: string;
  contracts: number;
  riskUsd: number;
  sizeMult: number;
  spec: Instrument;
}

export type EntryResult = { ok: true; trade: Trade; duplicate: boolean } | { ok: false; reasonCode: 'ORDER_REJECTED'; reasonText: string; trade: Trade };

/** Price on the tick grid. `dir` picks the side so a stop is never moved toward the entry. */
export function toTick(price: number, tick: number, dir: 'nearest' | 'up' | 'down' = 'nearest'): string {
  const n = price / tick;
  const rounded = dir === 'up' ? Math.ceil(n - 1e-9) : dir === 'down' ? Math.floor(n + 1e-9) : Math.round(n);
  return (rounded * tick).toFixed(decimalsOf(tick));
}

/** Sends entries: persist first, look up before sending, never retry a POST (an unknown outcome is resolved by clOrdId lookup in the manager). */
export class OrderExecutor {
  constructor(private readonly port: ExecutionPort, private readonly store: TradeStore, private readonly now: () => number = Date.now) {}

  async enter({ candidate: c, cycleId, contracts, riskUsd, sizeMult, spec }: EntryPlan): Promise<EntryResult> {
    const { port, store } = this;
    const clOrdId = entryClientOrderId(port.env, c.instId, c.candleTs, c.direction);
    const existing = store.byClOrdId(port.env, clOrdId);
    if (existing) return { ok: true, trade: existing, duplicate: true }; // same signal again (rescan, restart): never a second order

    const long = c.direction === 'long';
    const trade = store.insert({
      env: port.env, instId: c.instId, direction: c.direction, cycleId, candleTs: c.candleTs, clOrdId, contracts, entry: c.entry, stopLoss: c.stopLoss, takeProfit: c.takeProfit,
      ctVal: spec.ctVal, sizeMult, riskUsd, createdAt: this.now(), expiresAt: c.candleTs + (1 + ENTRY_VALID_BARS) * HOUR_MS,
    });

    try {
      await port.setLeverage(c.instId); // idempotent; also repairs a leverage changed by hand
      const ack = await port.place({
        instId: c.instId, tdMode: 'isolated', side: long ? 'buy' : 'sell', ordType: 'post_only', sz: String(contracts), px: toTick(c.entry, spec.tickSz), clOrdId,
        attachAlgoOrds: [{
          slTriggerPx: toTick(c.stopLoss, spec.tickSz, long ? 'down' : 'up'), slOrdPx: '-1', slTriggerPxType: 'mark',
          tpTriggerPx: toTick(c.takeProfit, spec.tickSz), tpOrdPx: '-1', tpTriggerPxType: 'mark',
        }],
      });
      store.update(trade.id, { ordId: ack.ordId });
      return { ok: true, trade: store.get(trade.id)!, duplicate: false };
    } catch (err) {
      // The request may have reached OKX: keep the trade pending and let the manager resolve it by clOrdId. Anything else is a rejection.
      if (err instanceof OkxAmbiguousError) {
        store.update(trade.id, { note: 'outcome unknown; resolved by clOrdId lookup' });
        return { ok: true, trade: store.get(trade.id)!, duplicate: false };
      }
      const reasonText = err instanceof Error ? err.message : String(err);
      store.update(trade.id, { status: 'failed', note: reasonText, closedAt: this.now() });
      return { ok: false, reasonCode: 'ORDER_REJECTED', reasonText, trade: store.get(trade.id)! };
    }
  }
}
