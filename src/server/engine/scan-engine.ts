import { resolveShadowOutcomes } from '../ai/shadow-outcome-tracker';
import type { AiService } from '../ai/ai-service';
import type { CycleSummary } from '../../shared/decision-types';
import { CandleStore } from '../market/candle-store';
import type { DecisionEventStore } from '../db/decision-event-store';
import type { OkxClientHub } from '../okx/okx-client-hub';
import { strategyConfig } from '../strategy/strategy-config';
import type { UiSocketHub } from '../ui-socket-hub';
import { runScanCycle, type ScanState } from './scan-cycle';
import { ScanScheduler } from './scan-scheduler';

export interface ScanEngine {
  scheduler: ScanScheduler;
}

/** Wires one scan cycle to the OKX clients, the event store and the UI socket. */
export function createScanEngine(okx: OkxClientHub, store: DecisionEventStore, hub: UiSocketHub, ai?: AiService, onCycle?: (summary: CycleSummary) => Promise<void>): ScanEngine {
  const candleStore = new CandleStore();
  const state: ScanState = { openInterestCcy: new Map(), snapshotAt: 0 }; // mutated by runScanCycle

  async function job(): Promise<void> {
    const clients = okx.clients; // read per cycle: the environment may have been switched
    const { summary, events } = await runScanCycle({
      market: clients.market,
      candleStore,
      state,
      config: strategyConfig,
      env: clients.env,
      getOpenInstIds: async () => {
        const [positions, orders] = await Promise.all([clients.account.positions(), clients.trade.pendingOrders()]);
        return [...new Set([...positions.filter((p) => p.pos !== 0).map((p) => p.instId), ...orders.map((o) => String(o.instId))])];
      },
    });
    if (ai && summary.status === 'ok' && summary.candidates.length > 0) {
      try {
        const openPositions = await clients.account.positions().then((ps) => ps.filter((p) => p.pos !== 0).map((p) => ({ instId: p.instId, direction: p.pos > 0 ? ('long' as const) : ('short' as const) })), () => null);
        const reviewed = await ai.gate.review({ env: summary.env, cycleId: summary.cycleId }, summary.candidates, (c) => ({
          regime: summary.regime, regimeFacts: summary.regimeFacts, h1: candleStore.get(c.instId, '1H'), h4: candleStore.get(c.instId, '4H'), openPositions,
        }));
        if (reviewed) {
          events.push(...reviewed.events);
          summary.aiReviews = reviewed.reviews;
        }
      } catch (err) {
        console.error('AI gate failed; candidates stay unreviewed (no trade):', err); // aiReviews stays unset
      }
    }
    store.saveCycle(summary, events);
    store.prune();
    hub.broadcast('decision', events);
    hub.broadcast('cycle', summary);
    await onCycle?.(summary).catch((err) => console.error('execution hand-off failed:', err));
    if (ai) await resolveShadowOutcomes({ store: ai.store, candleStore, market: clients.market, env: summary.env }).catch((err) => console.error('shadow outcome update failed:', err));
    console.log(`scan ${summary.cycleId}: status=${summary.status} regime=${summary.regime} dataErrors=${summary.dataErrors} candidates=${summary.candidates.map((c) => `${c.instId}:${c.direction}:${c.score}`).join(',') || 'none'}`);
  }

  return { scheduler: new ScanScheduler(job) };
}
