import { describe, expect, it } from 'vitest';
import { OkxRateLimiter } from './okx-rate-limiter';

describe('OkxRateLimiter', () => {
  it('lets max calls through immediately, then waits for the window to slide', async () => {
    const limiter = new OkxRateLimiter({ '/x': { max: 3, windowMs: 200 } });
    const start = Date.now();
    for (let i = 0; i < 3; i++) await limiter.acquire('/x');
    expect(Date.now() - start).toBeLessThan(100);
    await limiter.acquire('/x');
    expect(Date.now() - start).toBeGreaterThanOrEqual(190);
  });

  it('never lets more than max through in any window under concurrent callers', async () => {
    const limiter = new OkxRateLimiter({ '/x': { max: 5, windowMs: 100 } });
    const stamps: number[] = [];
    await Promise.all(Array.from({ length: 30 }, () => limiter.acquire('/x').then(() => stamps.push(Date.now()))));
    for (const t of stamps) {
      expect(stamps.filter((s) => s >= t && s < t + 100).length).toBeLessThanOrEqual(5);
    }
  });

  it('limits groups independently', async () => {
    const limiter = new OkxRateLimiter({ '/a': { max: 1, windowMs: 300 } }, { max: 100, windowMs: 300 });
    await limiter.acquire('/a');
    const start = Date.now();
    await limiter.acquire('/b');
    expect(Date.now() - start).toBeLessThan(100);
  });
});
