import type { AppConfig } from '../config';
import { sendJson, type ApiRoute } from '../http-server';
import type { ScanScheduler } from '../engine/scan-scheduler';
import type { OkxClientHub } from '../okx/okx-client-hub';

/** What the dashboard header needs in one call: environment, what is configured, and how fresh the exchange link is. */
export function statusRoutes(config: AppConfig, okx: OkxClientHub, scheduler: ScanScheduler): ApiRoute[] {
  return [
    {
      method: 'GET',
      path: '/api/status',
      handler: async (_req, res) => {
        // Best effort: the header shows "-" when the balance cannot be read.
        const equity = await okx.clients.account.balance('USDT').then((b) => b.details.find((d) => d.ccy === 'USDT')?.eq ?? null, () => null);
        sendJson(res, 200, {
          env: okx.clients.env,
          equity,
          scanning: scheduler.isRunning,
          executionEnabled: config.executionEnabled,
          ai: { mode: config.aiGateMode, jev: config.typesafeApiKey !== null, llm: config.anthropicApiKey !== null, model: config.llmModel },
          okxSyncAgeMs: okx.syncAgeMs,
        });
      },
    },
  ];
}
