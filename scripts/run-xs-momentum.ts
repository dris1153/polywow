// npm run backtest:xs -- [--from 2026-12-03] [--to 2024-12-01] [--universe real|demo]
// Pre-registered cross-sectional momentum; fixed rules, no grid. --from restricts the report to forward weeks.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluateXsGate, runXsMomentum, xsConfig, xsMetrics } from '../src/server/backtest/xs-momentum';
import { loadXsPairs } from '../src/server/backtest/xs-pairs';
import { loadConfig } from '../src/server/config';
import { openDatabase } from '../src/server/db/database';
import { HistoryStore } from '../src/server/db/history-store';
import { createPublicMarketApi } from '../src/server/okx/okx-public-market';

if (existsSync('.env')) process.loadEnvFile('.env');

const dataDir = process.env.DATA_DIR?.trim() || './data';
const flag = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const fromArg = flag('from');
const forwardFrom = fromArg ? Date.parse(`${fromArg}T00:00:00Z`) : 0;
if (Number.isNaN(forwardFrom)) throw new Error('--from must be YYYY-MM-DD');
const toArg = flag('to');
const until = toArg ? Date.parse(`${toArg}T00:00:00Z`) : Infinity;
if (Number.isNaN(until)) throw new Error('--to must be YYYY-MM-DD');
const universe = flag('universe') ?? 'real';
if (universe !== 'real' && universe !== 'demo') throw new Error('--universe must be real or demo');

async function demoListed(): Promise<Set<string>> {
  const market = await createPublicMarketApi(loadConfig(), 'demo');
  return new Set((await market.instruments()).map((i) => i.instId));
}
const db = openDatabase(join(dataDir, 'polywow.db'));
const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

try {
  const history = new HistoryStore(db);
  const tradable = universe === 'demo' ? await demoListed() : null;
  const pairs = loadXsPairs(history, tradable);
  const from = Math.min(...pairs.map((p) => p.candles[0]!.ts));
  const to = Math.min(until, Math.max(...pairs.map((p) => p.candles.at(-1)!.ts)) + 3_600_000);

  const periods = runXsMomentum(pairs, Math.max(from, forwardFrom), to);
  if (periods.length === 0) {
    console.log('no complete weekly periods in range yet');
    db.close();
    process.exit(0);
  }
  const m = xsMetrics(periods);
  const gate = evaluateXsGate(periods);

  const configHash = createHash('sha256').update(JSON.stringify(xsConfig)).digest('hex').slice(0, 12);
  console.log(`config ${configHash}, universe ${universe}${fromArg ? `, from ${fromArg}` : ''}${toArg ? `, until ${toArg}` : ''}`);
  console.log(`${pairs.length} pairs, ${m.periods} weekly periods ${day(periods[0]!.startTs)} .. ${day(periods.at(-1)!.endTs)}`);
  console.log(`mean net ${pct(m.meanNet)}/wk (sd ${pct(m.stdNet)}), lower90 ${pct(m.lowerBound90)}, Sharpe ${m.sharpe.toFixed(2)}, total ${m.totalReturnPct.toFixed(1)}%, maxDD ${m.maxDrawdownPct.toFixed(1)}%, hit ${(m.hitRate * 100).toFixed(0)}%`);
  console.log(`long leg ${pct(m.avgLongGross)}/wk, short leg ${pct(m.avgShortGross)}/wk (gross), cost ${pct(m.avgCost)}/wk, legs traded ${m.avgTradedLegs.toFixed(1)}/wk, median eligible ${m.medianEligible}`);
  console.log('\n2-month windows:');
  for (const w of gate.windows) console.log(`  ${day(w.from)}..${day(w.to)} periods=${w.periods} net=${w.netPct.toFixed(1)}%`);
  console.log('\nGATE (pre-registered):');
  for (const c of gate.checks) console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}: ${c.value.toFixed(4)} (need ${c.name.includes('drawdown') ? '<=' : c.name.includes('bound') ? '>' : '>='} ${c.threshold})`);
  console.log(`\nVERDICT: ${gate.status}`);

  const dir = join(dataDir, 'backtests');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `xs-momentum-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify({ config: xsConfig, configHash, universe, forwardFrom: fromArg ?? null, metrics: m, gate, periods }, null, 2));
  console.log(`saved ${file}`);
} finally {
  db.close();
}
