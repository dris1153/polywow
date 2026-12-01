import type { Bar, Candle } from '../okx/okx-types';

export interface CandlePort {
  candles(instId: string, bar: Bar, limit?: number): Promise<Candle[]>;
}

export const BAR_MS = { '1H': 3_600_000, '4H': 14_400_000 } as const;

/**
 * Fixed trailing window. EMA200 seeds from the window start, so live and backtest must evaluate the
 * same number of bars (the backtester slices the same trailing WINDOW per decision).
 */
export const WINDOW = 300;
const SEED_LIMIT = WINDOW + 1; // +1: the newest returned candle is the unconfirmed current one
const INCREMENTAL_LIMIT = 5;

/** Confirmed, contiguous candles only, ascending, per instrument and bar. Seeds once, then fetches a few bars per cycle. */
export class CandleStore {
  private readonly data = new Map<string, Candle[]>();

  get(instId: string, bar: keyof typeof BAR_MS): Candle[] {
    return this.data.get(`${instId}|${bar}`) ?? [];
  }

  async refresh(port: CandlePort, instId: string, bar: keyof typeof BAR_MS): Promise<Candle[]> {
    const key = `${instId}|${bar}`;
    const stored = this.data.get(key);
    const last = stored?.at(-1);

    if (!stored || !last) return this.seed(port, instId, bar, key);

    const fresh = confirmedAscending(await port.candles(instId, bar, INCREMENTAL_LIMIT));
    const oldest = fresh[0];
    if (!oldest) return stored;
    // The fetched window starts after our last bar: bars are missing (bot was paused), so refetch the full history.
    if (oldest.ts > last.ts + BAR_MS[bar]) return this.seed(port, instId, bar, key);

    return this.store(key, [...stored.filter((c) => c.ts < oldest.ts), ...fresh], bar);
  }

  private async seed(port: CandlePort, instId: string, bar: keyof typeof BAR_MS, key: string): Promise<Candle[]> {
    return this.store(key, confirmedAscending(await port.candles(instId, bar, SEED_LIMIT)), bar);
  }

  /** Indicators are index-based, so a hole would silently shift them: keep only the contiguous tail. */
  private store(key: string, candles: Candle[], bar: keyof typeof BAR_MS): Candle[] {
    const tail = contiguousTail(candles.slice(-WINDOW), BAR_MS[bar]);
    this.data.set(key, tail);
    return tail;
  }
}

function confirmedAscending(rows: Candle[]): Candle[] {
  return rows.filter((c) => c.confirmed).sort((a, b) => a.ts - b.ts);
}

export function contiguousTail(candles: Candle[], barMs: number): Candle[] {
  for (let i = candles.length - 1; i > 0; i--) {
    if (candles[i]!.ts - candles[i - 1]!.ts !== barMs) return candles.slice(i);
  }
  return candles;
}

/** Open time of the most recent fully closed candle at `now`. */
export function lastClosedOpenTs(now: number, barMs: number): number {
  return Math.floor(now / barMs) * barMs - barMs;
}
