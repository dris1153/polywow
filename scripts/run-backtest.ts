// npm run backtest   (walk-forward over the cached history; writes a report and prints the gate verdict)
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BacktestReportStore } from '../src/server/backtest/backtest-gate';
import { runBacktest } from '../src/server/backtest/run-backtest';
import type { Metrics } from '../src/server/backtest/performance-metrics';
import { openDatabase } from '../src/server/db/database';
import { HistoryStore } from '../src/server/db/history-store';
import { TIMEFRAMES, type TimeframeName } from '../src/server/backtest/signal-generator';
import { strategyConfig } from '../src/server/strategy/strategy-config';

if (existsSync('.env')) process.loadEnvFile('.env');

const argValue = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const timeframe = (argValue('timeframe') ?? '1h') as TimeframeName;
if (!(timeframe in TIMEFRAMES)) throw new Error(`--timeframe must be one of: ${Object.keys(TIMEFRAMES).join(', ')}`);

const dataDir = process.env.DATA_DIR?.trim() || './data';
const db = openDatabase(join(dataDir, 'polywow.db'));

const fmt = (m: Metrics) =>
  `trades=${m.trades} win=${(m.winRate * 100).toFixed(0)}% exp=${m.expectancyR.toFixed(3)}R PF=${m.profitFactor.toFixed(2)} ret=${m.totalReturnPct.toFixed(1)}% maxDD=${m.maxDrawdownPct.toFixed(1)}% sharpe=${m.sharpe.toFixed(2)} /mo=${m.tradesPerMonth.toFixed(1)}`;
const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);

try {
  const started = Date.now();
  const { id, report } = runBacktest(new HistoryStore(db), new BacktestReportStore(db), { cfg: strategyConfig, timeframe, label: argValue('label'), onProgress: (m) => console.log(m) });
  const wf = report.walkForward;

  console.log(`\nreport #${id} (attempt ${report.attempt}, ${report.timeframe}: ${report.label}) ${day(report.range.from)} .. ${day(report.range.to)}, ${report.pairs} pairs, ${Math.round((Date.now() - started) / 1000)}s`);
  console.log('\nfold | test window            | chosen                         | tuned OOS | default OOS');
  for (const f of wf.folds) {
    const c = f.chosen;
    console.log(`${day(f.testFrom)}..${day(f.testTo)} | score>=${c.minScore} R=${c.rewardR ?? 'dflt'} regime=${c.regimeMode} ${c.setups}`);
    console.log(`   tuned:   ${fmt(f.tunedTest)}\n   default: ${fmt(f.defaultTest)}`);
  }
  console.log(`\nPOOLED OOS tuned:   ${fmt(wf.pooledTuned)}`);
  console.log(`POOLED OOS default: ${fmt(wf.pooledDefault)}`);
  console.log(`FULL history default (informational): ${fmt(wf.fullDefault)}`);
  console.log('\nGROSS vs NET per group (default params, out-of-sample):');
  for (const [group, b] of [...Object.entries(wf.breakdown.bySetup), ...Object.entries(wf.breakdown.byDirection)]) {
    console.log(`  ${group.padEnd(15)} n=${b.trades} gross=${b.avgGrossR.toFixed(3)}R cost=${b.avgCostR.toFixed(3)}R net=${b.avgNetR.toFixed(3)}R`);
  }
  console.log('\nGATE (defaults, out-of-sample):');
  for (const c of report.gate.checks) console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}: ${Number(c.value).toFixed(3)} (need ${c.name.includes('drawdown') ? '<=' : c.name.includes('lower bound') ? '>' : '>='} ${c.threshold})`);
  console.log(`\nVERDICT: ${report.gate.status}`);

  const dir = join(dataDir, 'backtests');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `report-${id}.json`), JSON.stringify(report, null, 2));
  console.log(`saved ${join(dir, `report-${id}.json`)}`);
} finally {
  db.close();
}
