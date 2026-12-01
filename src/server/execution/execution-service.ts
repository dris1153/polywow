import type { DecisionEventStore } from '../db/decision-event-store';
import type { TradeStore } from '../db/trade-store';
import type { OkxClientHub } from '../okx/okx-client-hub';
import { strategyConfig } from '../strategy/strategy-config';
import type { UiSocketHub } from '../ui-socket-hub';
import { EngineController } from './engine-controller';
import { portOf } from './execution-port';

const TICK_MS = 60_000;

/** Starts the risk and execution engine (EXECUTION=1). It begins paused after a fresh install: entries need an explicit resume. */
export function startExecution(okx: OkxClientHub, trades: TradeStore, events: DecisionEventStore, hub: UiSocketHub): { controller: EngineController; stop: () => void } {
  const controller = new EngineController({
    port: () => portOf(okx.clients),
    store: trades,
    limits: strategyConfig.limits,
    switchEnv: (env) => okx.switchTo(env),
    emit: (batch) => {
      if (batch.length === 0) return;
      events.appendEvents(batch);
      hub.broadcast('decision', batch);
    },
  });
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    controller.tick().catch((err) => console.error('execution tick failed:', err)).finally(() => (running = false));
  };
  controller.start().then(
    () => console.log(`Execution engine ready (${controller.state}); entries need an explicit resume while paused`),
    (err) => console.error('Execution engine failed to start:', err),
  );
  const timer = setInterval(tick, TICK_MS);
  timer.unref();
  return { controller, stop: () => clearInterval(timer) };
}
