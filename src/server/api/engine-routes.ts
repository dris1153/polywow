import type { IncomingMessage, ServerResponse } from 'node:http';
import type { TradeStore } from '../db/trade-store';
import type { EngineController } from '../execution/engine-controller';
import { readJsonBody, sendJson, type ApiRoute } from '../http-server';
import type { OkxClientHub } from '../okx/okx-client-hub';

const DAY_MS = 86_400_000;

type Body = Record<string, unknown>;
const body = async (req: IncomingMessage): Promise<Body> => ((await readJsonBody(req).catch(() => ({}))) as Body | null) ?? {};

/** Without a controller (EXECUTION=0) only the status route exists and reports the engine as disabled. */
export function engineRoutes(controller: EngineController | null, store: TradeStore, okx: OkxClientHub): ApiRoute[] {
  const status: ApiRoute = { method: 'GET', path: '/api/engine', handler: (_req, res) => sendJson(res, 200, controller ? { enabled: true, ...controller.status() } : { enabled: false }) };
  if (!controller) return [status];

  const command = (path: string, run: (b: Body, res: ServerResponse) => unknown | Promise<unknown>): ApiRoute => ({
    method: 'POST',
    path,
    handler: async (req, res) => sendJson(res, 200, (await run(await body(req), res)) ?? { ok: true }),
  });

  return [
    status,
    command('/api/engine/pause', () => controller.pause()),
    command('/api/engine/resume', () => controller.resume()),
    command('/api/engine/kill', (b) => controller.kill(b.confirm)),
    command('/api/engine/env', (b) => (b.env === 'demo' || b.env === 'live' ? controller.switchEnv(b.env) : { ok: false, reason: 'env must be "demo" or "live"' })),
    command('/api/engine/confirm-mode', (b) => controller.setConfirmMode(b.on === true)),
    command('/api/candidates/approve', async (b) => ({ ok: typeof b.id === 'string' && (await controller.approve(b.id)) })),
    command('/api/candidates/reject', (b) => ({ ok: typeof b.id === 'string' && controller.reject(b.id) })),
    {
      method: 'GET',
      path: '/api/positions',
      handler: async (_req, res) => {
        const ours = new Set(store.active(okx.clients.env).map((t) => t.instId));
        const positions = (await okx.clients.account.positions()).filter((p) => p.pos !== 0);
        sendJson(res, 200, positions.map((p) => ({ ...p, engine: ours.has(p.instId) })));
      },
    },
    {
      method: 'GET',
      path: '/api/trades',
      handler: (req, res) => sendJson(res, 200, store.recent(okx.clients.env, Math.min(Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('limit')) || 50, 200))),
    },
    {
      method: 'GET',
      path: '/api/equity',
      handler: (req, res) => {
        const days = Math.min(Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('days')) || 7, 90);
        sendJson(res, 200, store.equitySeries(okx.clients.env, Date.now() - days * DAY_MS));
      },
    },
  ];
}
