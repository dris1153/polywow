import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { aiRoutes } from './api/ai-routes';
import { engineRoutes } from './api/engine-routes';
import { statusRoutes } from './api/status-routes';
import { TradeStore } from './db/trade-store';
import { startExecution } from './execution/execution-service';
import { createAiService } from './ai/ai-service';
import { backtestRoutes } from './api/backtest-routes';
import { decisionRoutes } from './api/decision-routes';
import { BacktestReportStore, configHash, isLiveAllowed } from './backtest/backtest-gate';
import { defaultCostModel } from './backtest/fill-simulator';
import { strategyConfig } from './strategy/strategy-config';
import { ConfigError, loadConfig } from './config';
import { DecisionEventStore } from './db/decision-event-store';
import { openDatabase } from './db/database';
import { createScanEngine } from './engine/scan-engine';
import { createHttpServer, type ApiRoute } from './http-server';
import { OkxClientHub } from './okx/okx-client-hub';
import { attachSocketHub } from './ui-socket-hub';
import { startXsForward } from './xs/xs-forward-service';

async function boot(): Promise<void> {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = loadConfig();
  const db = openDatabase(join(config.dataDir, 'polywow.db'));

  const reports = new BacktestReportStore(db);
  // Re-evaluated on every call (boot, env switch, every live entry order), never cached.
  const liveGuard = () => isLiveAllowed(reports, configHash(strategyConfig, defaultCostModel));
  const okx = new OkxClientHub(config, liveGuard);
  await okx.start(config.okxEnv); // refuses to start in live mode without a passing backtest

  const routes: ApiRoute[] = []; // filled below: routes need the scheduler, which needs the socket hub, which needs the server
  const server = createHttpServer({ config, routes });
  const hub = attachSocketHub(server, config.sessionSecret);

  const store = new DecisionEventStore(db);
  const ai = createAiService(config, db);
  const trades = new TradeStore(db);
  const execution = config.executionEnabled ? startExecution(okx, trades, store, hub) : null;
  const { scheduler } = createScanEngine(okx, store, hub, ai, execution ? (summary) => execution.controller.onCandidates(summary) : undefined);
  routes.push(...decisionRoutes({ store, scheduler, okx }), ...aiRoutes(ai.store, okx), ...engineRoutes(execution?.controller ?? null, trades, okx), ...statusRoutes(config, okx, scheduler));

  routes.push(...backtestRoutes(reports));

  let stopXs: (() => void) | undefined;
  server.listen(config.port, () => {
    console.log(`polywow listening on :${config.port} (OKX_ENV=${config.okxEnv})`);
    scheduler.start();
    if (process.env.XS_FORWARD === '1') {
      if (config.okxEnv === 'demo') stopXs = startXsForward(config, okx, db);
      else console.warn('XS_FORWARD=1 ignored: the momentum forward test runs on the demo account only');
    }
  });

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    scheduler.stop();
    stopXs?.();
    execution?.stop();
    okx.close();
    hub.close();
    server.close(() => {
      try {
        db.close();
      } finally {
        process.exit(0);
      }
    });
    server.closeAllConnections();
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (err) => {
    console.error(event, err);
    process.exit(1);
  });
}

boot().catch((err) => {
  console.error(err instanceof ConfigError ? err.message : err);
  process.exit(1);
});
