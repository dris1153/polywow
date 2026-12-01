import { createHash } from 'node:crypto';
import type { Direction } from '../../shared/decision-types';

const HOUR_MS = 3_600_000;

/**
 * Deterministic OKX clOrdId (max 32 alphanumeric) for the entry of one signal. The same signal always maps to the same id, so a retry
 * after a crash looks the order up instead of sending it twice; demo and live never share ids.
 */
export function entryClientOrderId(env: 'demo' | 'live', instId: string, candleTs: number, direction: Direction): string {
  const inst = createHash('sha1').update(instId).digest('hex').slice(0, 10);
  return `pw${env === 'demo' ? 'd' : 'l'}${Math.floor(candleTs / HOUR_MS).toString(36)}${inst}${direction === 'long' ? 'b' : 's'}e`;
}
