import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AppConfig } from './config';
import {
  LoginRateLimiter,
  checkPassword,
  clearCookieHeader,
  createSessionToken,
  isAuthenticated,
  sessionCookieHeader,
} from './dashboard-auth';
import { isSameOrigin } from './request-origin';
import { serveStatic } from './static-files';

export interface ApiRoute {
  method: 'GET' | 'POST';
  path: string;
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
}

export interface HttpServerOptions {
  config: Pick<AppConfig, 'dashboardPassword' | 'sessionSecret'> & { trustProxy?: boolean };
  /** Authenticated API routes registered by later phases. */
  routes?: ApiRoute[];
  webRoot?: string;
}

const MAX_BODY_BYTES = 4096;

export function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(body));
}

export async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error('Body too large');
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function isSecure(req: IncomingMessage): boolean {
  return String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]?.trim() === 'https';
}

// Only behind a trusted proxy is the last x-forwarded-for entry (the one the proxy appended) the real client.
function clientKey(req: IncomingMessage, trustProxy: boolean): string {
  const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim() : '';
  return forwarded || req.socket.remoteAddress || 'unknown';
}

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
};

export function createHttpServer(options: HttpServerOptions): Server {
  const { config, routes = [], webRoot = 'dist/web' } = options;
  const limiter = new LoginRateLimiter();

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const { pathname } = url;
    const method = req.method ?? 'GET';

    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    if (pathname.startsWith('/api/')) {
      res.setHeader('cache-control', 'no-store');
      if (method !== 'GET' && !isSameOrigin(req)) return sendJson(res, 403, { error: 'Cross-origin request blocked' });
    }

    if (pathname === '/healthz') return sendJson(res, 200, { ok: true });

    if (pathname === '/api/login' && method === 'POST') {
      if (!limiter.allow(clientKey(req, config.trustProxy ?? false))) return sendJson(res, 429, { error: 'Too many attempts' });
      const body = (await readJsonBody(req).catch(() => null)) as { password?: unknown } | null;
      if (body === null) return sendJson(res, 400, { error: 'Bad request' });
      if (typeof body.password !== 'string' || !checkPassword(body.password, config.dashboardPassword)) {
        return sendJson(res, 401, { error: 'Invalid password' });
      }
      const cookie = sessionCookieHeader(createSessionToken(config.sessionSecret), isSecure(req));
      return sendJson(res, 200, { ok: true }, { 'set-cookie': cookie });
    }

    if (pathname === '/api/logout' && method === 'POST') {
      return sendJson(res, 200, { ok: true }, { 'set-cookie': clearCookieHeader(isSecure(req)) });
    }

    if (pathname.startsWith('/api/')) {
      if (!isAuthenticated(req, config.sessionSecret)) return sendJson(res, 401, { error: 'Unauthorized' });
      if (pathname === '/api/session' && method === 'GET') return sendJson(res, 200, { ok: true });
      const route = routes.find((r) => r.method === method && r.path === pathname);
      if (!route) return sendJson(res, 404, { error: 'Not found' });
      return void (await route.handler(req, res));
    }

    if (method !== 'GET' && method !== 'HEAD') return void res.writeHead(405).end();
    await serveStatic(webRoot, pathname, res);
  }

  return createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error('Unhandled request error:', err instanceof Error ? err.message : err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Internal error' });
      else res.end();
    });
  });
}
