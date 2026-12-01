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
export function createScanEngine(okx: OkxClientHub, store: DecisionEventStore, hub: UiSocketHub): ScanEngine {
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
    store.saveCycle(summary, events);
    store.prune();
    hub.broadcast('decision', events);
    hub.broadcast('cycle', summary);
    console.log(`scan ${summary.cycleId}: status=${summary.status} regime=${summary.regime} dataErrors=${summary.dataErrors} candidates=${summary.candidates.map((c) => `${c.instId}:${c.direction}:${c.score}`).join(',') || 'none'}`);
  }

  return { scheduler: new ScanScheduler(job) };
}
