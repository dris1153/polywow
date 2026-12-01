import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { StrategyConfig } from '../strategy/strategy-config';
import type { CostModel } from './fill-simulator';
import type { Metrics } from './performance-metrics';
import { defaultWalkForward, type FoldResult, type WalkForwardOptions, type WalkForwardResult } from './walk-forward';
import { RISK_PER_TRADE } from './performance-metrics';

export interface GateThresholds {
  minTrades: number;
  minExpectancyR: number;
  minProfitFactor: number;
  maxDrawdownPct: number;
  minProfitableFoldShare: number;
  minFolds: number;
  minPairs: number;
}

/** Bump whenever detector, scoring, filter, indicator or simulation code changes: a PASS must not survive a logic edit. */
export const BACKTEST_CODE_VERSION = 1;

const Z90 = 1.64;

export const defaultThresholds: GateThresholds = { minTrades: 100, minExpectancyR: 0.1, minProfitFactor: 1.2, maxDrawdownPct: 20, minProfitableFoldShare: 0.6, minFolds: 4, minPairs: 10 };

export interface GateCheck {
  name: string;
  value: number;
  threshold: number;
  pass: boolean;
}

export interface GateResult {
  status: 'PASS' | 'FAIL';
  checks: GateCheck[];
}

/** The gate judges the strategy-config defaults (what live runs) over the out-of-sample test windows. */
export function evaluateGate(pooledDefault: Metrics, folds: FoldResult[], ctx: { pairs: number }, t: GateThresholds = defaultThresholds): GateResult {
  const profitableShare = folds.length ? folds.filter((f) => f.defaultTest.totalReturnPct > 0).length / folds.length : 0;
  const checks: GateCheck[] = [
    { name: 'OOS trades', value: pooledDefault.trades, threshold: t.minTrades, pass: pooledDefault.trades >= t.minTrades },
    { name: 'Expectancy after costs (R)', value: pooledDefault.expectancyR, threshold: t.minExpectancyR, pass: pooledDefault.expectancyR >= t.minExpectancyR },
    { name: 'Profit factor', value: pooledDefault.profitFactor, threshold: t.minProfitFactor, pass: pooledDefault.profitFactor >= t.minProfitFactor },
    { name: 'Max drawdown % (at 1% risk)', value: pooledDefault.maxDrawdownPct, threshold: t.maxDrawdownPct, pass: pooledDefault.maxDrawdownPct <= t.maxDrawdownPct },
    { name: 'Profitable folds share', value: profitableShare, threshold: t.minProfitableFoldShare, pass: profitableShare >= t.minProfitableFoldShare },
    // An expectancy that clears the bar but not its own noise is luck: require the 90% lower bound above zero.
    { name: 'Expectancy lower bound, 90% (R)', value: pooledDefault.expectancyR - Z90 * pooledDefault.expectancySe, threshold: 0, pass: pooledDefault.expectancyR - Z90 * pooledDefault.expectancySe > 0 },
    { name: 'Walk-forward folds', value: folds.length, threshold: t.minFolds, pass: folds.length >= t.minFolds },
    { name: 'Pairs in universe', value: ctx.pairs, threshold: t.minPairs, pass: ctx.pairs >= t.minPairs },
  ];
  return { status: checks.every((c) => c.pass) ? 'PASS' : 'FAIL', checks };
}

/** Identifies the exact strategy + cost assumptions a report was produced for. */
export function configHash(
  strategy: StrategyConfig,
  cost: CostModel,
  thresholds: GateThresholds = defaultThresholds,
  walkForward: WalkForwardOptions = defaultWalkForward,
  timeframe = '1h',
): string {
  const payload = { version: BACKTEST_CODE_VERSION, riskPerTrade: RISK_PER_TRADE, strategy, cost, thresholds, walkForward, timeframe };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
}

export interface BacktestReport {
  createdAt: number;
  /** Signal timeframe the report was produced for ('1h' = the live scanner's timeframe). */
  timeframe: string;
  /** What this attempt tried, written before the run so results cannot be rationalized afterwards. */
  label: string;
  configHash: string;
  /** How many reports exist including this one: repeated tuning makes a lucky pass more likely. */
  attempt: number;
  range: { from: number; to: number };
  pairs: number;
  notes: string[];
  strategy: StrategyConfig;
  cost: CostModel;
  thresholds: GateThresholds;
  gate: GateResult;
  walkForward: WalkForwardResult;
}

type Row = { id: number; created_at: number; config_hash: string; status: 'PASS' | 'FAIL'; report_json: string };

export class BacktestReportStore {
  constructor(private readonly db: DatabaseSync) {}

  count(): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS n FROM backtest_reports').get() as { n: number }).n);
  }

  save(report: BacktestReport): number {
    const r = this.db.prepare('INSERT INTO backtest_reports (created_at, config_hash, status, report_json) VALUES (?, ?, ?, ?)').run(report.createdAt, report.configHash, report.gate.status, JSON.stringify(report));
    return Number(r.lastInsertRowid);
  }

  list(limit = 20): { id: number; createdAt: number; configHash: string; status: 'PASS' | 'FAIL' }[] {
    const rows = this.db.prepare('SELECT id, created_at, config_hash, status FROM backtest_reports ORDER BY id DESC LIMIT ?').all(limit) as Row[];
    return rows.map((r) => ({ id: r.id, createdAt: r.created_at, configHash: r.config_hash, status: r.status }));
  }

  get(id: number): BacktestReport | null {
    const row = this.db.prepare('SELECT report_json FROM backtest_reports WHERE id = ?').get(id) as Pick<Row, 'report_json'> | undefined;
    return row ? JSON.parse(row.report_json) : null;
  }

  latest(): { id: number; createdAt: number; configHash: string; status: 'PASS' | 'FAIL' } | null {
    return this.list(1)[0] ?? null;
  }
}

const MAX_REPORT_AGE_MS = 45 * 86_400_000;

/** Live trading requires the LATEST report to be a PASS for exactly the current strategy + cost assumptions, and recent. */
export function isLiveAllowed(store: BacktestReportStore, currentHash: string, now = Date.now()): { allowed: boolean; reason: string } {
  const latest = store.latest();
  if (!latest) return { allowed: false, reason: 'No backtest report exists. Run npm run backtest.' };
  if (latest.configHash !== currentHash) return { allowed: false, reason: 'Strategy or cost config changed since the latest backtest. Re-run npm run backtest.' };
  if (latest.status !== 'PASS') return { allowed: false, reason: `Latest backtest #${latest.id} failed the gate.` };
  // Age is measured by the data the report covers, not by when it was run: a backtest on a stale cache must not look fresh.
  const dataEnd = store.get(latest.id)?.range.to ?? 0;
  if (now - dataEnd > MAX_REPORT_AGE_MS) return { allowed: false, reason: `Latest backtest #${latest.id} covers data older than 45 days.` };
  return { allowed: true, reason: `Backtest #${latest.id} passed the gate.` };
}
