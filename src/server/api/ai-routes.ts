import type { AiReviewStore } from '../db/ai-review-store';
import { sendJson, type ApiRoute } from '../http-server';
import type { OkxClientHub } from '../okx/okx-client-hub';

const MAX_LIMIT = 200;

export function aiRoutes(store: AiReviewStore, okx: OkxClientHub): ApiRoute[] {
  return [
    {
      method: 'GET',
      path: '/api/ai/reviews',
      handler: (req, res) => {
        const p = new URL(req.url ?? '/', 'http://localhost').searchParams;
        const limit = Math.min(Number(p.get('limit')) || 50, MAX_LIMIT);
        // The stored prompt is large and only useful for audit; list rows without it.
        sendJson(res, 200, store.recent(okx.clients.env, p.get('instId') ?? undefined, limit).map(({ llmPrompt: _prompt, ...rest }) => rest));
      },
    },
    {
      method: 'GET',
      path: '/api/ai/stats',
      handler: (_req, res) => sendJson(res, 200, store.stats(okx.clients.env)),
    },
  ];
}
