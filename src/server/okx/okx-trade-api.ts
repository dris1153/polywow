import { OkxApiError, first, type OkxRestClient } from './okx-rest-client';
import type { OrderAck, Raw } from './okx-types';

export interface AttachAlgoOrd {
  slTriggerPx?: string;
  /** "-1" = market when triggered. */
  slOrdPx?: string;
  slTriggerPxType?: 'last' | 'index' | 'mark';
  tpTriggerPx?: string;
  tpOrdPx?: string;
  tpTriggerPxType?: 'last' | 'index' | 'mark';
}

export interface PlaceOrderParams {
  instId: string;
  tdMode: 'isolated' | 'cross';
  side: 'buy' | 'sell';
  ordType: 'market' | 'limit' | 'post_only' | 'fok' | 'ioc';
  /** Contracts for SWAP. */
  sz: string;
  px?: string;
  /** Required: it is the only handle for reconciling an order whose outcome is unknown. */
  clOrdId: string;
  posSide?: 'long' | 'short';
  reduceOnly?: boolean;
  attachAlgoOrds?: AttachAlgoOrd[];
}

export interface OrderRef {
  instId: string;
  ordId?: string;
  clOrdId?: string;
}

// Orders still queued at the exchange after this long are dropped instead of filling late (OKX expTime header).
const ORDER_EXPIRY_MS = 5000;
const CL_ORD_ID = /^[a-zA-Z0-9]{1,32}$/;

/** Throws when an acknowledgement list is empty or any item reports a failure. */
function checkAcks<T extends { sCode?: string; sMsg?: string }>(acks: T[], path: string): T[] {
  if (acks.length === 0) throw new Error(`OKX returned no acknowledgement for ${path}`);
  const failed = acks.find((a) => a.sCode !== undefined && a.sCode !== '0');
  if (failed) throw new OkxApiError('1', '', 200, acks);
  return acks;
}

export class OkxTradeApi {
  /** `entryGuard` runs before every new entry order and throws to block it (live gate). Cancels and closes are never guarded. */
  constructor(private readonly rest: OkxRestClient, private readonly entryGuard?: () => void) {}

  /** Entry/amend orders carry expTime so they are dropped, not filled late; cancels do not (a late cancel beats a lost one). */
  private async order(path: string, body: object, expires: boolean): Promise<OrderAck> {
    const acks = await this.rest.post<OrderAck>(path, body, expires ? { expiresInMs: ORDER_EXPIRY_MS } : {});
    return checkAcks(acks, path)[0]!;
  }

  async placeOrder(params: PlaceOrderParams): Promise<OrderAck> {
    if (!CL_ORD_ID.test(params.clOrdId)) throw new Error('clOrdId must be 1-32 alphanumeric characters');
    this.entryGuard?.();
    return this.order('/api/v5/trade/order', params, true);
  }

  cancelOrder(ref: OrderRef): Promise<OrderAck> {
    return this.order('/api/v5/trade/cancel-order', ref, false);
  }

  amendOrder(ref: OrderRef & { newSz?: string; newPx?: string }): Promise<OrderAck> {
    return this.order('/api/v5/trade/amend-order', ref, true);
  }

  /** Looks up one order (also after it left the pending list); null when OKX does not know it. */
  async getOrder(ref: OrderRef): Promise<Raw | null> {
    try {
      return first(await this.rest.get<Raw>('/api/v5/trade/order', { instId: ref.instId, ordId: ref.ordId, clOrdId: ref.clOrdId }, true), 'trade/order');
    } catch (err) {
      if (err instanceof OkxApiError && err.code === '51603') return null; // order does not exist
      throw err;
    }
  }

  pendingOrders(instType = 'SWAP', instId?: string): Promise<Raw[]> {
    return this.rest.get<Raw>('/api/v5/trade/orders-pending', { instType, instId }, true);
  }

  /** Standalone algo order (conditional, oco, move_order_stop); params follow OKX field names. */
  async placeAlgo(params: Raw): Promise<Raw> {
    return checkAcks(await this.rest.post<Raw>('/api/v5/trade/order-algo', params), 'order-algo')[0]!;
  }

  async amendAlgo(params: Raw): Promise<Raw> {
    return checkAcks(await this.rest.post<Raw>('/api/v5/trade/amend-algos', params), 'amend-algos')[0]!;
  }

  async cancelAlgos(items: { algoId: string; instId: string }[]): Promise<Raw[]> {
    return checkAcks(await this.rest.post<Raw>('/api/v5/trade/cancel-algos', items), 'cancel-algos');
  }

  pendingAlgos(ordType: string, instType = 'SWAP'): Promise<Raw[]> {
    return this.rest.get<Raw>('/api/v5/trade/orders-algo-pending', { ordType, instType }, true);
  }

  async closePosition(params: { instId: string; mgnMode: 'isolated' | 'cross'; posSide?: 'long' | 'short' }): Promise<Raw> {
    return checkAcks(await this.rest.post<Raw>('/api/v5/trade/close-position', params), 'close-position')[0]!;
  }
}
