import type { HistoryStore } from '../db/history-store';
import { CycleRecorder } from '../engine/cycle-recorder';
import { buildLiquidUniverse } from '../market/universe-builder';
import type { OkxMarketApi } from '../okx/okx-market-api';
import { strategyConfig } from '../strategy/strategy-config';

/**
 * Instruments to keep fresh: BTC, today's top-N liquid pairs, and every cached pair that is still listed.
 * Nothing is pruned: delisted pairs keep their candles so research does not silently regain survivorship bias.
 */
export async function resolveSyncIds(market: OkxMarketApi, history: HistoryStore, top: number, now = Date.now()): Promise<{ ids: string[]; delisted: number }> {
  const [instruments, tickers] = await Promise.all([market.instruments(), market.tickers()]);
  const rec = new CycleRecorder('sync', 'live', () => now);
  const liquid = buildLiquidUniverse(instruments, tickers, { ...strategyConfig, liquidity: { ...strategyConfig.liquidity, topN: top } }, now, rec);
  const listed = new Set(instruments.map((i) => i.instId));
  const cached = history.instruments();
  const stillListed = cached.filter((id) => listed.has(id));
  return { ids: [...new Set(['BTC-USDT-SWAP', ...liquid.map((l) => l.instrument.instId), ...stillListed])], delisted: cached.length - stillListed.length };
}
