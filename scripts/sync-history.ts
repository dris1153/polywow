// npm run history:sync -- [--months 24] [--top 80]  (public data only; resumable, safe to re-run)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { syncHistory } from '../src/server/backtest/history-sync';
import { resolveSyncIds } from '../src/server/backtest/sync-universe';
import { loadConfig } from '../src/server/config';
import { openDatabase } from '../src/server/db/database';
import { HistoryStore } from '../src/server/db/history-store';
import { createPublicMarketApi } from '../src/server/okx/okx-public-market';

if (existsSync('.env')) process.loadEnvFile('.env');

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? Number(process.argv[i + 1]) : fallback;
  if (!Number.isFinite(v) || v <= 0) throw new Error(`--${name} must be a positive number`);
  return v;
};

const months = arg('months', 24);
const top = arg('top', 80);
const config = loadConfig();
const db = openDatabase(join(config.dataDir, 'polywow.db'));

try {
  const market = await createPublicMarketApi(config);
  const history = new HistoryStore(db);
  const { ids, delisted } = await resolveSyncIds(market, history, top);
  console.log(`syncing ${ids.length} instruments, ${months} months of 1H candles (${delisted} cached delisted pairs kept as is)`);

  const started = Date.now();
  const gapped = await syncHistory(market, history, ids, { months, onProgress: (m) => console.log(m) });
  console.log(`done in ${Math.round((Date.now() - started) / 1000)}s`);
  if (gapped.length > 0) {
    console.error(`Cache has gaps for: ${gapped.join(', ')}. Backtests would silently drop older history; investigate before trusting results.`);
    process.exitCode = 1;
  }
} finally {
  db.close();
}
