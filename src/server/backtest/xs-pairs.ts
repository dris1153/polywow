import type { HistoryStore } from '../db/history-store';
import { contiguousTail } from '../market/candle-store';
import type { XsPair } from './xs-momentum';

const H1 = 3_600_000;

/** Cached pairs with at least 30 days of contiguous 1H history, optionally restricted to a tradable set. */
export function loadXsPairs(history: HistoryStore, allowed?: Set<string> | null): XsPair[] {
  return history
    .instruments()
    .filter((id) => !allowed || allowed.has(id))
    .map((instId) => ({ instId, candles: contiguousTail(history.candles(instId), H1) }))
    .filter((p) => p.candles.length > 24 * 30);
}
