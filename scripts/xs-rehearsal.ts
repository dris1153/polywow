// npm run xs:rehearsal  (DEMO account only) - one full open + close cycle of the forward-test executor against the real demo API.
// Uses a throw-away ledger (data/xs-rehearsal.db) and a fake clock, so the forward-test ledger is untouched. Never run it
// while the server is inside its weekly rebalance window: both trade the same demo account. Fills are
// priced against stale reference candles, so slippage numbers from this run are meaningless; it only proves the mechanics.
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { loadXsPairs } from '../src/server/backtest/xs-pairs';
import { loadConfig } from '../src/server/config';
import { openDatabase } from '../src/server/db/database';
import { HistoryStore } from '../src/server/db/history-store';
import { XsStore } from '../src/server/db/xs-store';
import { OkxClientHub } from '../src/server/okx/okx-client-hub';
import { WEEK_MS, XsExecutor } from '../src/server/xs/xs-executor';
import { createHistoryRefresher, exchangeOf } from '../src/server/xs/xs-forward-service';

if (existsSync('.env')) process.loadEnvFile('.env');
const config = loadConfig();
if (config.okxEnv !== 'demo') throw new Error('Rehearsal runs on the demo account only (OKX_ENV=demo)');

const rehearsalPath = join(config.dataDir, 'xs-rehearsal.db');
for (const suffix of ['', '-wal', '-shm']) rmSync(rehearsalPath + suffix, { force: true });
const mainDb = openDatabase(join(config.dataDir, 'polywow.db'));
const scratchDb = openDatabase(rehearsalPath);
const hub = new OkxClientHub(config); // no live guard: live is refused
const history = new HistoryStore(mainDb);
const store = new XsStore(scratchDb);

try {
  const clients = await hub.start('demo');
  const boundary = Math.floor(Date.now() / WEEK_MS) * WEEK_MS;
  let clock = boundary + 120_000;
  const executor = new XsExecutor({
    exchange: () => exchangeOf(hub),
    store,
    refreshHistory: createHistoryRefresher(config, history),
    loadPairs: (allowed) => {
      const pairs = loadXsPairs(history, allowed);
      if (clock < boundary + WEEK_MS) return pairs;
      // Week 2 has no real data yet: extend every series with illiquid flat bars so the book is flat (fresh data, nothing eligible).
      return pairs.map((p) => {
        const last = p.candles.at(-1)!;
        const extra = Array.from({ length: Math.round((boundary + WEEK_MS - last.ts) / 3_600_000) }, (_, i) => ({ ...last, ts: last.ts + (i + 1) * 3_600_000, volQuote: 1 }));
        return { ...p, candles: [...p.candles, ...extra] };
      });
    },
    now: () => clock,
    forwardStart: boundary,
    idPrefix: `xr${Math.random().toString(36).slice(2, 6)}`,
  });

  const before = await clients.account.positions();
  console.log(`demo positions before: ${before.filter((p) => p.pos !== 0).length}`);

  const show = (ts: number) => {
    const row = store.rebalance('demo', ts);
    console.log(`\n${new Date(ts).toISOString()} -> ${row?.status} ${row?.note ?? ''} (eligible ${row?.book?.eligible}, equity ${row?.equity})`);
    for (const f of row ? store.fills(row.id) : []) console.log(`  ${f.kind.padEnd(5)} ${f.side.padEnd(4)} ${f.instId.padEnd(18)} sz ${f.sz} ref ${f.refPx} fill ${f.fillPx} x ${f.fillSz} fee ${f.fee} [${f.status}] ${f.note ?? ''}`);
  };

  console.log('--- week 1: open the book');
  await executor.tick();
  show(boundary);

  // Next week nothing is liquid enough (synthetic flat bars), so the executor must close the whole book with reduce-only orders.
  console.log('\n--- week 2: flat book closes everything');
  clock = boundary + WEEK_MS + 120_000;
  await executor.tick();
  show(boundary + WEEK_MS);

  const left = (await clients.account.positions()).filter((p) => p.pos !== 0 && !before.some((b) => b.instId === p.instId && b.pos === p.pos));
  if (left.length > 0) {
    console.log(`\ncleaning up ${left.length} leftover position(s)`);
    for (const p of left) await clients.trade.closePosition({ instId: p.instId, mgnMode: p.mgnMode === 'isolated' ? 'isolated' : 'cross' });
  }
  console.log('\nrehearsal done');
} finally {
  hub.close();
  mainDb.close();
  scratchDb.close();
}
