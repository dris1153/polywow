export interface RateLimit {
  max: number;
  windowMs: number;
}

// Roughly 25% under OKX's documented per-endpoint limits (requests per 2s).
const W = 2000;
export const OKX_RATE_LIMITS: Record<string, RateLimit> = {
  '/api/v5/public/time': { max: 8, windowMs: W },
  '/api/v5/public/instruments': { max: 15, windowMs: W },
  '/api/v5/public/funding-rate': { max: 8, windowMs: W },
  '/api/v5/public/funding-rate-history': { max: 8, windowMs: W },
  '/api/v5/public/open-interest': { max: 15, windowMs: W },
  '/api/v5/market/tickers': { max: 15, windowMs: W },
  '/api/v5/market/candles': { max: 30, windowMs: W },
  '/api/v5/market/history-candles': { max: 15, windowMs: W },
  '/api/v5/account/config': { max: 4, windowMs: W },
  '/api/v5/account/set-position-mode': { max: 4, windowMs: W },
  '/api/v5/account/balance': { max: 8, windowMs: W },
  '/api/v5/account/positions': { max: 8, windowMs: W },
  '/api/v5/account/set-leverage': { max: 15, windowMs: W },
  '/api/v5/trade/order': { max: 30, windowMs: W },
  '/api/v5/trade/order-algo': { max: 30, windowMs: W },
  '/api/v5/trade/amend-order': { max: 30, windowMs: W },
  '/api/v5/trade/amend-algos': { max: 30, windowMs: W },
  // Emergency paths (kill switch) get generous budgets.
  '/api/v5/trade/cancel-order': { max: 45, windowMs: W },
  '/api/v5/trade/cancel-algos': { max: 45, windowMs: W },
  '/api/v5/trade/close-position': { max: 30, windowMs: W },
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Sliding-window limiter keyed by endpoint path. */
export class OkxRateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly limits: Record<string, RateLimit> = OKX_RATE_LIMITS,
    private readonly fallback: RateLimit = { max: 10, windowMs: W },
  ) {}

  async acquire(group: string): Promise<void> {
    const { max, windowMs } = this.limits[group] ?? this.fallback;
    for (;;) {
      const now = Date.now();
      const recent = (this.hits.get(group) ?? []).filter((t) => now - t < windowMs);
      if (recent.length < max) {
        recent.push(now);
        this.hits.set(group, recent);
        return;
      }
      this.hits.set(group, recent);
      await sleep(recent[0]! + windowMs - now);
    }
  }
}
