// npm run xs:report  (forward-test status from stored data only; checks follow the pre-registration in phase-08)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runXsMomentum, xsConfig } from '../src/server/backtest/xs-momentum';
import { loadXsPairs } from '../src/server/backtest/xs-pairs';
import { loadConfig } from '../src/server/config';
import { openDatabase } from '../src/server/db/database';
import { HistoryStore } from '../src/server/db/history-store';
import { XsStore } from '../src/server/db/xs-store';
import { createPublicMarketApi } from '../src/server/okx/okx-public-market';
import { XS_FORWARD_START } from '../src/server/xs/xs-forward-service';
import { buildLedger, executionStats, type LedgerRebalance } from '../src/server/xs/xs-ledger';

if (existsSync('.env')) process.loadEnvFile('.env');

const config = loadConfig();
const db = openDatabase(join(config.dataDir, 'polywow.db'));
const pct = (v: number, d = 2) => `${(v * 100).toFixed(d)}%`;
const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);

try {
  const store = new XsStore(db);
  const rebalances: LedgerRebalance[] = store.rebalances('demo').map((row) => ({ row, legs: store.legs(row.id), fills: store.fills(row.id) }));
  if (rebalances.length === 0) {
    console.log(`No rebalances recorded yet (the first one is due ${day(XS_FORWARD_START)} 00:00 UTC).`);
    process.exit(0);
  }

  const weeks = buildLedger(rebalances);
  const tradable = new Set((await (await createPublicMarketApi(config, 'demo')).instruments()).filter((i) => i.state === 'live').map((i) => i.instId));
  const model = new Map(runXsMomentum(loadXsPairs(new HistoryStore(db), tradable), XS_FORWARD_START, Date.now()).map((p) => [p.startTs, p.net]));

  console.log('\nRebalances:');
  for (const r of rebalances) console.log(`  ${day(r.row.boundaryTs)} ${r.row.status.padEnd(8)} eligible=${r.row.book?.eligible ?? '-'} legs=${r.row.book ? r.row.book.longs.length * 2 : '-'} ${r.row.note ?? ''}`);

  console.log('\nWeekly realized vs model (same universe, model has no funding):');
  for (const w of weeks) console.log(`  ${day(w.boundaryTs)} realized ${pct(w.ret)} (pnl ${pct(w.pnl / w.equity)}, funding ${pct(w.funding / w.equity)}, fees ${pct(w.fees / w.equity)}) model ${model.has(w.boundaryTs) ? pct(model.get(w.boundaryTs)!) : 'n/a'}${w.unpriced ? ` UNPRICED legs: ${w.unpriced}` : ''}`);

  const n = weeks.length;
  const mean = n ? weeks.reduce((a, w) => a + w.ret, 0) / n : 0;
  const sd = n > 1 ? Math.sqrt(weeks.reduce((a, w) => a + (w.ret - mean) ** 2, 0) / (n - 1)) : 0;
  const se = n > 1 ? sd / Math.sqrt(n) : 0;
  console.log(`\nEdge (realized, demo universe): ${n} complete weeks, mean ${pct(mean)}/wk, SE ${pct(se)}, lower90 ${pct(mean - 1.64 * se)}`);
  console.log('Informational only: the pre-registered W26/W60 verdicts use the full-market series (npm run backtest:xs -- --from 2026-12-03), not this demo ledger.');

  const e = executionStats(rebalances);
  const modelCost = xsConfig.takerFee + xsConfig.slippage;
  for (const r of rebalances) for (const f of r.fills.filter((x) => x.status === 'failed' || x.status === 'skipped')) console.log(`  not traded: ${day(r.row.boundaryTs)} ${f.instId} ${f.kind}: ${f.note ?? ''}`);
  console.log(`\nExecution: ${e.filled}/${e.attempted} orders filled, ${e.skipped} legs skipped before sending (fill rate of intended legs ${pct(e.fillRate, 1)}), slippage ${pct(e.avgSlippage, 3)}, fee ${pct(e.avgFeeRate, 3)}, cost/leg ${pct(e.avgCostPerLeg, 3)} vs model ${pct(modelCost, 3)}`);
  console.log(`  E1 fill rate >= 95%: ${e.fillRate >= 0.95 ? 'ok' : 'FAIL'}`);
  console.log(`  E2 cost/leg <= 2x model: ${e.attempted === 0 ? 'n/a' : e.avgCostPerLeg <= 2 * modelCost ? 'ok' : 'FAIL'}`);
  console.log('  E3 no duplicates after forced restart: manual (kill the server mid-rebalance once and compare order counts)');
} finally {
  db.close();
}
