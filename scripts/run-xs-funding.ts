// npm run backtest:funding  (hypothesis 4, pre-registered in the phase 4 research log; fixed rules, no grid, run once)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FUNDING_LOOKBACK_DAYS, MIN_SETTLEMENTS, fundingSignal, type FundingPoint } from '../src/server/backtest/xs-funding';
import { evaluateXsGate, runXsMomentum, xsConfig, xsMetrics, type XsPeriod } from '../src/server/backtest/xs-momentum';
import { loadXsPairs } from '../src/server/backtest/xs-pairs';
import { openDatabase } from '../src/server/db/database';
import { HistoryStore } from '../src/server/db/history-store';

if (existsSync('.env')) process.loadEnvFile('.env');

const dataDir = process.env.DATA_DIR?.trim() || './data';
const db = openDatabase(join(dataDir, 'polywow.db'));
const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

try {
  const history = new HistoryStore(db);
  const byInst = new Map<string, FundingPoint[]>();
  for (const id of history.instruments()) {
    const rows = history.refFunding(id);
    if (rows.length > 0) byInst.set(id, rows);
  }
  const pairs = loadXsPairs(history, null).filter((p) => byInst.has(p.instId)); // exact-ticker Binance match only
  if (pairs.length === 0) throw new Error('No funding data. Run npm run funding:sync first.');
  const from = Math.min(...pairs.map((p) => p.candles[0]!.ts));
  const to = Math.max(...pairs.map((p) => p.candles.at(-1)!.ts)) + 3_600_000;

  const periods = runXsMomentum(pairs, from, to, xsConfig, fundingSignal(byInst));
  if (periods.length === 0) throw new Error('No complete weekly periods.');
  const m = xsMetrics(periods);
  const gate = evaluateXsGate(periods);

  const priceOnly: XsPeriod[] = periods.map((p) => ({ ...p, net: p.net - (p.funding ?? 0) }));
  const po = xsMetrics(priceOnly);
  const avgFunding = periods.reduce((a, p) => a + (p.funding ?? 0), 0) / periods.length;
  const half = Math.floor(periods.length / 2);
  const halves = [periods.slice(0, half), periods.slice(half)].map((h) => xsMetrics(h));

  const configHash = createHash('sha256').update(JSON.stringify({ xsConfig, FUNDING_LOOKBACK_DAYS, MIN_SETTLEMENTS })).digest('hex').slice(0, 12);
  console.log(`hypothesis 4, config ${configHash}: ${pairs.length} pairs with Binance funding, ${m.periods} weekly periods ${day(periods[0]!.startTs)} .. ${day(periods.at(-1)!.endTs)}`);
  console.log(`NET (price + funding - costs): mean ${pct(m.meanNet)}/wk (sd ${pct(m.stdNet)}), lower90 ${pct(m.lowerBound90)}, Sharpe ${m.sharpe.toFixed(2)}, total ${m.totalReturnPct.toFixed(1)}%, maxDD ${m.maxDrawdownPct.toFixed(1)}%, hit ${(m.hitRate * 100).toFixed(0)}%`);
  console.log(`  price only: mean ${pct(po.meanNet)}/wk, lower90 ${pct(po.lowerBound90)}, Sharpe ${po.sharpe.toFixed(2)} | funding ${pct(avgFunding)}/wk | cost ${pct(m.avgCost)}/wk`);
  console.log(`  long leg ${pct(m.avgLongGross)}/wk, short leg ${pct(m.avgShortGross)}/wk (price, gross) | legs traded ${m.avgTradedLegs.toFixed(1)}/wk, median eligible ${m.medianEligible}`);
  console.log(`  halves (information only): first ${pct(halves[0]!.meanNet)}/wk (Sharpe ${halves[0]!.sharpe.toFixed(2)}), second ${pct(halves[1]!.meanNet)}/wk (Sharpe ${halves[1]!.sharpe.toFixed(2)})`);
  console.log('\n2-month windows:');
  for (const w of gate.windows) console.log(`  ${day(w.from)}..${day(w.to)} periods=${w.periods} net=${w.netPct.toFixed(1)}%`);
  console.log('\nGATE (pre-registered, verbatim):');
  for (const c of gate.checks) console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}: ${c.value.toFixed(4)} (need ${c.name.includes('drawdown') ? '<=' : c.name.includes('bound') ? '>' : '>='} ${c.threshold})`);
  console.log(`\nVERDICT: ${gate.status}${gate.status === 'PASS' && po.lowerBound90 <= 0 ? ' (carry, not prediction: price-only lower bound <= 0)' : ''}`);

  const dir = join(dataDir, 'backtests');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `xs-funding-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify({ configHash, metrics: m, priceOnly: po, gate, periods }, null, 2));
  console.log(`saved ${file}`);
} finally {
  db.close();
}
