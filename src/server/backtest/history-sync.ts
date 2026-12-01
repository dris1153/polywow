import type { HistoryStore } from '../db/history-store';
import type { Candle } from '../okx/okx-types';

const HOUR_MS = 3_600_000;
const MONTH_MS = 30 * 24 * HOUR_MS;

export interface HistoryPort {
  historyCandles(instId: string, bar: '1H', before?: number): Promise<Candle[]>;
  fundingRateHistory(instId: string, before?: number): Promise<{ fundingTime: number; realizedRate: number | null }[]>;
}

export interface SyncOptions {
  months: number;
  now?: number;
  onProgress?: (msg: string) => void;
}

/** Pages 1H candles from `from` (exclusive upper bound, newest-first pages) down to `stopTs`, saving each page. */
async function pageBack(port: HistoryPort, store: HistoryStore, instId: string, from: number | undefined, stopTs: number): Promise<number> {
  let before = from;
  let saved = 0;
  for (;;) {
    const page = await port.historyCandles(instId, '1H', before);
    if (page.length === 0) break;
    store.saveCandles(instId, page);
    saved += page.length;
    const oldest = Math.min(...page.map((c) => c.ts));
    if (oldest <= stopTs || before === oldest) break;
    before = oldest;
  }
  return saved;
}

/**
 * Resumable: fills the gap between the cache and now, then extends older history until `months` back.
 * Safe to re-run; INSERT OR REPLACE makes pages idempotent.
 */
export async function syncInstrumentHistory(port: HistoryPort, store: HistoryStore, instId: string, opts: SyncOptions): Promise<{ saved: number; gaps: number }> {
  const now = opts.now ?? Date.now();
  const target = now - opts.months * MONTH_MS;
  const cached = store.range(instId);
  let saved = 0;

  if (!cached) {
    saved += await pageBack(port, store, instId, undefined, target);
  } else {
    // Newer part: page back from now until we reach what we already have. An internal gap (an interrupted earlier run)
    // means the cache is not contiguous, so re-page all the way down to the oldest cached bar to heal it.
    if (store.gapCount(instId) > 0) saved += await pageBack(port, store, instId, undefined, cached.min);
    else if (cached.max < now - 2 * HOUR_MS) saved += await pageBack(port, store, instId, undefined, cached.max);
    // Older part: only if the cache does not already reach the target.
    if (cached.min > target) saved += await pageBack(port, store, instId, cached.min, target);
  }

  await syncFunding(port, store, instId);
  const gaps = store.gapCount(instId);
  opts.onProgress?.(`${instId}: +${saved} candles${gaps > 0 ? `, WARNING ${gaps} gap(s) in the cache` : ''}`);
  return { saved, gaps };
}

/** Realized funding is only retained by OKX for about a month, so one or two pages is everything there is. */
async function syncFunding(port: HistoryPort, store: HistoryStore, instId: string): Promise<void> {
  let before: number | undefined;
  for (let page = 0; page < 20; page++) {
    const rows = await port.fundingRateHistory(instId, before).catch(() => []);
    if (rows.length === 0) return;
    store.saveFunding(instId, rows);
    const oldest = Math.min(...rows.map((r) => r.fundingTime));
    if (before === oldest) return;
    before = oldest;
  }
}

/** Returns the instruments whose cache still has gaps (the caller must not trust them). */
export async function syncHistory(port: HistoryPort, store: HistoryStore, instIds: string[], opts: SyncOptions): Promise<string[]> {
  const gapped: string[] = [];
  for (const [idx, instId] of instIds.entries()) {
    opts.onProgress?.(`[${idx + 1}/${instIds.length}]`);
    if ((await syncInstrumentHistory(port, store, instId, opts)).gaps > 0) gapped.push(instId);
  }
  return gapped;
}
