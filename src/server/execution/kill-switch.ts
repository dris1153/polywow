import type { DecisionEvent } from '../../shared/decision-types';
import type { TradeStore } from '../db/trade-store';
import type { ExecutionPort, MakeEvent } from './execution-port';
import type { PositionManager } from './position-manager';

export interface KillDeps {
  port: ExecutionPort;
  store: TradeStore;
  manager: PositionManager;
  make: MakeEvent;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  maxMs?: number;
  retryMs?: number;
}

/**
 * Cancels every pending entry and closes every position this engine opened, retrying until none is left or `maxMs` passes.
 * Positions it did not open (the momentum forward test, manual trades) are never touched.
 */
export async function killAll(d: KillDeps): Promise<{ flat: boolean; events: DecisionEvent[] }> {
  const { port, store, manager, make } = d;
  const sleep = d.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = d.now ?? Date.now;
  const started = now();
  const events = [make('kill', 'manage', null, 'error', 'KILL_SWITCH', 'Kill switch: cancelling pending entries and closing every position opened by the engine')];

  for (;;) {
    for (const t of store.active(port.env)) {
      try {
        if (t.status === 'pending') await port.cancel({ instId: t.instId, clOrdId: t.clOrdId });
        else {
          store.update(t.id, { closeReason: 'KILL' });
          await port.closePosition(t.instId);
        }
      } catch {
        // retried below until the deadline
      }
    }
    events.push(...(await manager.tick())); // records trades that are now cancelled or closed
    const left = store.active(port.env).length;
    if (left === 0) return { flat: true, events };
    if (now() - started >= (d.maxMs ?? 60_000)) {
      events.push(make('kill', 'manage', null, 'error', 'KILL_SWITCH', `${left} trade(s) could not be closed within the deadline; the engine stays halted and keeps retrying`));
      return { flat: false, events };
    }
    await sleep(d.retryMs ?? 5000);
  }
}
