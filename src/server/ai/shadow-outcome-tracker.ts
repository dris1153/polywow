import { defaultCostModel, simulateTrade, type CostModel } from '../backtest/fill-simulator';
import type { AiReviewStore } from '../db/ai-review-store';
import type { CandlePort, CandleStore } from '../market/candle-store';

const BATCH = 50;

export interface ShadowDeps {
  store: AiReviewStore;
  candleStore: CandleStore;
  market: CandlePort;
  env: 'demo' | 'live';
  now?: () => number;
  cost?: CostModel;
}

/**
 * Replays every judged candidate (approved, reduced, vetoed or screened out) on the candles that followed, with the same
 * fill simulator and costs as the backtest. This is how we learn whether the AI's "no" was right, without placing orders.
 */
export async function resolveShadowOutcomes({ store, candleStore, market, env, now = Date.now, cost = defaultCostModel }: ShadowDeps): Promise<number> {
  let resolved = 0;
  for (const review of store.unresolved(env, BATCH)) {
    const { candidate: c } = review;
    try {
      const candles = await candleStore.refresh(market, c.instId, '1H');
      const signalIndex = candles.findIndex((x) => x.ts === c.candleTs);
      if (signalIndex < 0) {
        // The signal candle fell out of the trailing window (more than ~12 days old): it can no longer be replayed.
        if (candles.length > 0 && candles[0]!.ts > c.candleTs) store.saveShadow(review.id, now(), { filled: false, netR: null, exitReason: 'NO_DATA' });
        continue;
      }
      const sim = simulateTrade({ candles, signalIndex, direction: c.direction, entry: c.entry, stopLoss: c.stopLoss, rewardR: c.rr }, cost);
      if (sim.filled === 'open') continue;
      store.saveShadow(review.id, now(), sim.filled ? { filled: true, netR: sim.netR, exitReason: sim.exitReason } : { filled: false, netR: null, exitReason: 'NO_FILL' });
      resolved++;
    } catch {
      // Market data hiccup: leave it unresolved and retry next cycle.
    }
  }
  return resolved;
}
