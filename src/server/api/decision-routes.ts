import type { IncomingMessage } from 'node:http';
import type { DecisionEventStore } from '../db/decision-event-store';
import type { ScanScheduler } from '../engine/scan-scheduler';
import { sendJson, type ApiRoute } from '../http-server';
import type { OkxClientHub } from '../okx/okx-client-hub';
import type { Candle } from '../okx/okx-types';

export interface DecisionRouteDeps {
  store: DecisionEventStore;
  scheduler: ScanScheduler;
  okx: OkxClientHub;
}

const params = (req: IncomingMessage) => new URL(req.url ?? '/', 'http://localhost').searchParams;
const intParam = (v: string | null) => (v !== null && /^\d+$/.test(v) ? Number(v) : undefined);
const BARS = ['1H', '4H'] as const;
const CANDLE_CACHE_MS = 8_000;
const candleCache = new Map<string, { at: number; candles: Candle[] }>();

export function decisionRoutes({ store, scheduler, okx }: DecisionRouteDeps): ApiRoute[] {
  return [
    {
      method: 'GET',
      path: '/api/cycles',
      handler: (req, res) => sendJson(res, 200, store.listCycles(okx.clients.env, intParam(params(req).get('limit')) ?? 20)),
    },
    {
      method: 'GET',
      path: '/api/cycle',
      handler: (req, res) => {
        const id = params(req).get('id');
        const summary = id ? store.getCycle(id) : null;
        if (!summary) return sendJson(res, 404, { error: 'Cycle not found' });
        // A full cycle is ~500-700 events, so lift the default cap.
        sendJson(res, 200, { summary, events: store.queryEvents({ env: summary.env, cycleId: summary.cycleId, limit: 5000 }) });
      },
    },
    {
      method: 'GET',
      path: '/api/events',
      handler: (req, res) => {
        const p = params(req);
        sendJson(res, 200, store.queryEvents({
          env: okx.clients.env,
          cycleId: p.get('cycleId') ?? undefined,
          instId: p.get('instId') ?? undefined,
          stage: p.get('stage') ?? undefined,
          outcome: p.get('outcome') ?? undefined,
          before: intParam(p.get('before')),
          beforeId: p.get('beforeId') ?? undefined,
          limit: Math.min(intParam(p.get('limit')) ?? 200, 500),
        }));
      },
    },
    {
      method: 'GET',
      path: '/api/candles',
      handler: async (req, res) => {
        const p = params(req);
        const instId = p.get('instId') ?? '';
        const bar = BARS.find((b) => b === p.get('bar'));
        if (!/^[A-Z0-9]+-USDT-SWAP$/.test(instId) || !bar) return sendJson(res, 400, { error: 'instId (e.g. BTC-USDT-SWAP) and bar (1H|4H) are required' });
        // Newest candle (unconfirmed) is included so the chart can show the live bar. Cached briefly: the OKX limiter is shared with the scanner.
        const key = `${instId}|${bar}`;
        let hit = candleCache.get(key);
        if (!hit || Date.now() - hit.at > CANDLE_CACHE_MS) {
          hit = { at: Date.now(), candles: (await okx.clients.market.candles(instId, bar, 300)).sort((a, b) => a.ts - b.ts) };
          candleCache.set(key, hit);
        }
        sendJson(res, 200, { instId, bar, candles: hit.candles });
      },
    },
    {
      method: 'POST',
      path: '/api/scan-now',
      handler: (_req, res) => (scheduler.triggerNow() ? sendJson(res, 202, { started: true }) : sendJson(res, 409, { error: 'A scan is already running' })),
    },
  ];
}
