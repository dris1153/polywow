import type { IncomingMessage } from 'node:http';

/** Same-origin check for state-changing requests and WS upgrades; SameSite=Strict alone does not cover sibling subdomains. */
export function isSameOrigin(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'same-origin' || site === 'none';
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser client (curl, tests); it cannot carry a victim's cookie
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}
