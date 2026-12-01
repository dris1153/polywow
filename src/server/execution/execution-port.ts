import type { DecisionEvent, Metrics, Outcome, ReasonCode, Stage } from '../../shared/decision-types';
import type { OkxEnv } from '../config';
import type { OkxClients } from '../okx/okx-client-hub';
import type { OrderRef, PlaceOrderParams } from '../okx/okx-trade-api';
import type { Instrument, OrderAck, Position, Raw } from '../okx/okx-types';

/** The slice of the exchange the execution layer needs; the real one wraps OkxClients, tests supply a simulated one. */
export interface ExecutionPort {
  env: OkxEnv;
  specs(): Promise<Map<string, Instrument>>;
  /** USDT only: other coins cannot margin USDT swaps in single-currency margin mode. */
  account(): Promise<{ equity: number; availBal: number }>;
  positions(): Promise<Position[]>;
  posMode(): Promise<string>;
  setNetMode(): Promise<void>;
  pendingOrderCount(): Promise<number>;
  setLeverage(instId: string): Promise<void>;
  place(params: PlaceOrderParams): Promise<OrderAck>;
  order(ref: OrderRef): Promise<Raw | null>;
  cancel(ref: OrderRef): Promise<unknown>;
  /** Pending oco and conditional algo orders (the exchange-side SL/TP). */
  algos(): Promise<Raw[]>;
  amendAlgo(params: Raw): Promise<unknown>;
  placeAlgo(params: Raw): Promise<unknown>;
  closePosition(instId: string): Promise<unknown>;
  /** Most recent closed position of `instId` that was opened at or after `since`. */
  lastClosed(instId: string, since: number): Promise<{ closePx: number; pnlUsd: number } | null>;
}

export const LEVERAGE = 3;

export function portOf(clients: OkxClients): ExecutionPort {
  const { account, trade, market } = clients;
  return {
    env: clients.env,
    specs: async () => new Map((await market.instruments()).map((i) => [i.instId, i])),
    account: async () => {
      const usdt = (await account.balance('USDT')).details.find((d) => d.ccy === 'USDT');
      if (usdt?.eq == null || usdt.availBal == null) throw new Error('No USDT balance on the account');
      return { equity: usdt.eq, availBal: usdt.availBal };
    },
    positions: () => account.positions(),
    posMode: async () => (await account.config()).posMode,
    setNetMode: () => account.setPositionMode('net_mode'),
    pendingOrderCount: async () => (await trade.pendingOrders()).length,
    setLeverage: (instId) => account.setLeverage({ instId, lever: LEVERAGE, mgnMode: 'isolated' }),
    place: (p) => trade.placeOrder(p),
    order: (r) => trade.getOrder(r),
    cancel: (r) => trade.cancelOrder(r),
    algos: async () => (await Promise.all([trade.pendingAlgos('oco'), trade.pendingAlgos('conditional')])).flat(),
    amendAlgo: (p) => trade.amendAlgo(p),
    placeAlgo: (p) => trade.placeAlgo(p),
    closePosition: (instId) => trade.closePosition({ instId, mgnMode: 'isolated' }),
    lastClosed: async (instId, since) => {
      const row = (await account.positionsHistory(instId)).find((r) => Number(r.cTime) >= since);
      return row ? { closePx: Number(row.closeAvgPx), pnlUsd: Number(row.realizedPnl) } : null;
    },
  };
}

/** Builds engine events with unique ids; `cycleId` ties them to the scan cycle that caused them. */
export function eventFactory(env: OkxEnv, now: () => number) {
  let seq = 0;
  return (cycleId: string, stage: Stage, instId: string | null, outcome: Outcome, reasonCode: ReasonCode, reasonText: string, metrics: Metrics = {}): DecisionEvent => {
    const ts = now();
    return { id: `${cycleId}-x${ts.toString(36)}${(seq++).toString(36)}`, cycleId, env, ts, stage, instId, outcome, reasonCode, reasonText, metrics };
  };
}

export type MakeEvent = ReturnType<typeof eventFactory>;
