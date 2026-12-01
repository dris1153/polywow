import { describe, expect, it } from 'vitest';
import { entryClientOrderId } from './client-order-id';

const T = 1_700_000_000_000;

describe('entryClientOrderId', () => {
  it('is stable, alphanumeric and at most 32 characters', () => {
    const id = entryClientOrderId('demo', 'ETH-USDT-SWAP', T, 'long');
    expect(id).toBe(entryClientOrderId('demo', 'ETH-USDT-SWAP', T, 'long'));
    expect(id).toMatch(/^[a-zA-Z0-9]{1,32}$/);
    expect(entryClientOrderId('live', '1000SATS-USDT-SWAP-LONGNAME', T, 'short').length).toBeLessThanOrEqual(32);
  });

  it('differs by environment, instrument, signal candle and side', () => {
    const ids = new Set([
      entryClientOrderId('demo', 'ETH-USDT-SWAP', T, 'long'),
      entryClientOrderId('live', 'ETH-USDT-SWAP', T, 'long'),
      entryClientOrderId('demo', 'BTC-USDT-SWAP', T, 'long'),
      entryClientOrderId('demo', 'ETH-USDT-SWAP', T + 3_600_000, 'long'),
      entryClientOrderId('demo', 'ETH-USDT-SWAP', T, 'short'),
    ]);
    expect(ids.size).toBe(5);
  });
});
