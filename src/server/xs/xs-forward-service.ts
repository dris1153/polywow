import type { DatabaseSync } from 'node:sqlite';
import { syncHistory } from '../backtest/history-sync';
import { resolveSyncIds } from '../backtest/sync-universe';
import { loadXsPairs } from '../backtest/xs-pairs';
import type { AppConfig } from '../config';
import { HistoryStore } from '../db/history-store';
import { XsStore } from '../db/xs-store';
import type { OkxClientHub, OkxClients } from '../okx/okx-client-hub';
import { createPublicMarketApi } from '../okx/okx-public-market';
import { XsExecutor, type XsExchange } from './xs-executor';

/** First weekly boundary (Thu 00:00 UTC) after the forward test was pre-registered on 2026-12-01. */
export const XS_FORWARD_START = Date.parse('2026-12-03T00:00:00Z');
const TICK_MS = 60_000;
const SYNC_TOP = 80;
const SYNC_MONTHS = 24;

/** USDT collateral only: in single-currency margin mode other assets cannot margin USDT swaps (demo holds mostly other coins). */
async function usdtEquity(account: OkxClients['account']): Promise<number> {
  const usdt = (await account.balance('USDT')).details.find((d) => d.ccy === 'USDT')?.eq;
  if (usdt == null) throw new Error('No USDT balance on the account');
  return usdt;
}

const demoOnly = (env: string): void => {
  if (env !== 'demo') throw new Error('The momentum forward test only runs on the OKX demo account');
};

/** Adapts the current clients; the hub is read on every call because switching environment replaces them. */
export const exchangeOf = (okx: Pick<OkxClientHub, 'clients'>): XsExchange => {
  const c = okx.clients;
  return {
    env: c.env,
    instruments: () => c.market.instruments(),
    equity: () => usdtEquity(c.account),
    lastPrices: async () => new Map((await c.market.tickers()).map((t) => [t.instId, t.last])),
    positions: () => c.account.positions(),
    place: (p) => (demoOnly(c.env), c.trade.placeOrder(p)),
    order: (r) => c.trade.getOrder(r),
    cancel: (r) => (demoOnly(c.env), c.trade.cancelOrder(r)),
  };
};

/** Pulls fresh real-market candles (never the demo market, which lists only a subset) into the history cache. */
export const createHistoryRefresher = (config: AppConfig, history: HistoryStore) => async (): Promise<void> => {
  const market = await createPublicMarketApi(config);
  const { ids } = await resolveSyncIds(market, history, SYNC_TOP);
  await syncHistory(market, history, ids, { months: SYNC_MONTHS });
};

/** Runs the weekly momentum rebalance on the demo account (enable with XS_FORWARD=1). Returns a stop function. */
export function startXsForward(config: AppConfig, okx: OkxClientHub, db: DatabaseSync): () => void {
  const history = new HistoryStore(db);
  const executor = new XsExecutor({
    exchange: () => exchangeOf(okx),
    store: new XsStore(db),
    refreshHistory: createHistoryRefresher(config, history),
    loadPairs: (allowed) => loadXsPairs(history, allowed),
    now: Date.now,
    forwardStart: XS_FORWARD_START,
  });
  const run = () => executor.tick().catch((err) => console.error('Momentum forward test tick failed:', err instanceof Error ? err.message : err));
  const timer = setInterval(run, TICK_MS);
  timer.unref();
  void run();
  console.log('Momentum forward test armed (demo only, weekly Thu 00:00 UTC)');
  return () => clearInterval(timer);
}
