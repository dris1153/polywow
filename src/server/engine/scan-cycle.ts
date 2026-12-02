import { check, type Candidate, type CycleSummary, type Regime } from '../../shared/decision-types';
import type { CandlePort, CandleStore } from '../market/candle-store';
import { buildLiquidUniverse, type LiquidInstrument } from '../market/universe-builder';
import type { FundingRate, Instrument, OpenInterest, Ticker } from '../okx/okx-types';
import { applyFilters } from '../strategy/signal-filters';
import { scoreSetup } from '../strategy/setup-scoring';
import type { StrategyConfig } from '../strategy/strategy-config';
import { CycleRecorder } from './cycle-recorder';
import { evaluatePair, evaluateRegime, type PairOutcome, type RegimeOutcome } from './pair-evaluator';

export interface MarketPort extends CandlePort {
  instruments(): Promise<Instrument[]>;
  tickers(): Promise<Ticker[]>;
  fundingRate(instId: string): Promise<FundingRate>;
  openInterest(): Promise<OpenInterest[]>;
}

/** State kept between cycles. The open-interest baseline is only replaced hourly so manual scans do not shift it. */
export interface ScanState {
  openInterestCcy: Map<string, number>;
  snapshotAt: number;
}

export interface ScanDeps {
  market: MarketPort;
  candleStore: CandleStore;
  state: ScanState;
  /** Instruments with an open position or pending order; a failure blocks entries for the cycle. */
  getOpenInstIds: () => Promise<string[]>;
  config: StrategyConfig;
  env: 'demo' | 'live';
  now?: () => number;
  /** Wait before re-checking pairs whose latest candle OKX had not confirmed yet. */
  staleRetryDelayMs?: number;
}

const FETCH_CONCURRENCY = 5;
const OI_BASELINE_MIN_AGE_MS = 30 * 60_000;
const OI_SNAPSHOT_REFRESH_MS = 50 * 60_000;
const FUNDING_REFERENCE_MS = 8 * 3_600_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** OKX funding intervals vary (1h/4h/8h); normalise to a per-8h rate so one threshold applies everywhere. */
export function fundingPer8h(f: FundingRate): number {
  const interval = f.nextFundingTime !== null ? f.nextFundingTime - f.fundingTime : 0;
  return interval > 0 ? (f.fundingRate * FUNDING_REFERENCE_MS) / interval : f.fundingRate;
}

export async function runScanCycle(deps: ScanDeps): Promise<{ summary: CycleSummary; events: CycleRecorder['events'] }> {
  const { market, config, env } = deps;
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const rec = new CycleRecorder(CycleRecorder.newCycleId(startedAt), env, now);
  let regime: Regime = 'unknown';
  let regimeFacts: string[] = [];
  let candidates: Candidate[] = [];
  let status: CycleSummary['status'] = 'ok';

  try {
    const [instruments, tickers, openInterest] = await Promise.all([market.instruments(), market.tickers(), market.openInterest()]);
    const liquid = buildLiquidUniverse(instruments, tickers, config, startedAt, rec);

    const outcome = await regimeWithRetry(deps);
    regime = outcome.stale ? 'unknown' : outcome.regime;
    regimeFacts = outcome.stale ? ['BTC 4H candles are stale: the latest closed candle is missing'] : outcome.facts;
    const tradeable = regime === 'bull' || regime === 'bear';
    for (const { instrument } of liquid) {
      if (tradeable) rec.pass('regime', instrument.instId, 'REGIME_OK', `BTC regime is ${regime}`, { regime });
      else rec.reject('regime', instrument.instId, regime === 'shock' ? 'REGIME_SHOCK' : regime === 'chop' ? 'REGIME_CHOP' : 'REGIME_UNKNOWN', regimeFacts[0] ?? '', { regime });
    }
    rec.note('regime', 'info', tradeable ? 'REGIME_OK' : regime === 'shock' ? 'REGIME_SHOCK' : regime === 'chop' ? 'REGIME_CHOP' : 'REGIME_UNKNOWN', regimeFacts.join(' '), { regime });

    if (tradeable) candidates = await scanPairs(deps, rec, liquid, regime, openInterest);
    refreshOiBaseline(deps.state, openInterest, now());
  } catch (err) {
    status = 'failed';
    rec.note('cycle', 'error', 'CYCLE_FAILED', err instanceof Error ? err.message : String(err));
  }

  const summary: CycleSummary = { cycleId: rec.cycleId, env, startedAt, finishedAt: now(), regime, regimeFacts, status, dataErrors: rec.dataErrors, stageCounts: rec.counts, candidates };
  return { summary, events: rec.events };
}

async function regimeWithRetry(deps: ScanDeps): Promise<RegimeOutcome> {
  const now = deps.now ?? Date.now;
  const first = await evaluateRegime(deps, now());
  if (!first.stale) return first;
  await sleep(deps.staleRetryDelayMs ?? 20_000);
  return evaluateRegime(deps, now());
}

function refreshOiBaseline(state: ScanState, openInterest: OpenInterest[], now: number): void {
  if (state.snapshotAt !== 0 && now - state.snapshotAt < OI_SNAPSHOT_REFRESH_MS) return;
  state.openInterestCcy = new Map(openInterest.map((o) => [o.instId, o.oiCcy]));
  state.snapshotAt = now;
}

async function evaluateAll(deps: ScanDeps, liquid: LiquidInstrument[]): Promise<PairOutcome[]> {
  const now = deps.now ?? Date.now;
  const outcomes: PairOutcome[] = [];
  for (let i = 0; i < liquid.length; i += FETCH_CONCURRENCY) {
    outcomes.push(...(await Promise.all(liquid.slice(i, i + FETCH_CONCURRENCY).map((l) => evaluatePair(deps, l.instrument.instId, now())))));
  }

  // OKX confirms a candle a few seconds after the close; give stale pairs one more chance before recording the failure.
  const staleIdx = outcomes.flatMap((o, idx) => (o.status === 'stale' ? [idx] : []));
  if (staleIdx.length > 0) {
    await sleep(deps.staleRetryDelayMs ?? 20_000);
    for (let i = 0; i < staleIdx.length; i += FETCH_CONCURRENCY) {
      const chunk = staleIdx.slice(i, i + FETCH_CONCURRENCY);
      const retried = await Promise.all(chunk.map((idx) => evaluatePair(deps, liquid[idx]!.instrument.instId, now())));
      chunk.forEach((idx, k) => (outcomes[idx] = retried[k]!));
    }
  }
  return outcomes;
}

async function scanPairs(deps: ScanDeps, rec: CycleRecorder, liquid: LiquidInstrument[], regime: Regime, openInterest: OpenInterest[]): Promise<Candidate[]> {
  const { config } = deps;
  const now = (deps.now ?? Date.now)();
  const outcomes = await evaluateAll(deps, liquid);

  const found: Extract<PairOutcome, { status: 'setup' }>[] = [];
  outcomes.forEach((o, idx) => {
    const instId = liquid[idx]!.instrument.instId;
    if (o.status === 'setup') {
      found.push(o);
      rec.pass('setup', instId, 'SETUP_FOUND', `${o.setup.setup} ${o.setup.direction}`, {
        direction: o.setup.direction, setup: o.setup.setup, entry: o.setup.entry, stopLoss: o.setup.stopLoss, takeProfit: o.setup.takeProfit,
      });
    } else if (o.status === 'no_setup') rec.reject('setup', instId, 'NO_SETUP', 'No pullback or breakout setup on the last closed 1H candle');
    else rec.reject('setup', instId, o.status === 'stale' ? 'STALE_CANDLES' : 'DATA_ERROR', o.detail);
  });

  let openInstIds: string[] | null = null;
  try {
    openInstIds = await deps.getOpenInstIds();
  } catch {
    openInstIds = null;
  }

  const survivors: { setup: Extract<PairOutcome, { status: 'setup' }>['setup']; pair: Extract<PairOutcome, { status: 'setup' }>['pair']; fundingRate: number | null }[] = [];
  for (const { setup, pair } of found) {
    // Unknown funding does not block (recorded in the facts and metrics), but it is never silently assumed to be zero.
    const fundingRate = await deps.market.fundingRate(setup.instId).then(fundingPer8h, () => null);
    if (openInstIds === null) {
      rec.reject('filter', setup.instId, 'TRADING_HALTED', 'Open positions could not be read; entries are blocked for safety');
      continue;
    }
    const portfolio = { openInstIds }; // equity-based halts are enforced by the risk engine, not here
    const reject = applyFilters(setup, { pair, index: pair.h1.candles.length - 1, regime, portfolio, limits: config.limits, fundingRate }, config.filters);
    if (reject) rec.reject('filter', setup.instId, reject.reasonCode, reject.reasonText, reject.metrics);
    else {
      rec.pass('filter', setup.instId, 'FILTERS_OK', 'All filters passed', fundingRate === null ? { fundingUnknown: true } : { fundingPct8h: Number((fundingRate * 100).toFixed(4)) });
      survivors.push({ setup, pair, fundingRate });
    }
  }

  const { openInterestCcy: baseline, snapshotAt } = deps.state;
  const baselineUsable = snapshotAt !== 0 && now - snapshotAt >= OI_BASELINE_MIN_AGE_MS;
  const oiNow = new Map(openInterest.map((o) => [o.instId, o.oiCcy]));
  const scored = survivors
    .map(({ setup, pair, fundingRate }) => {
      const before = baseline.get(setup.instId);
      const current = oiNow.get(setup.instId);
      const oiChangePct = baselineUsable && before && current ? ((current - before) / before) * 100 : null;
      return scoreSetup(setup, { pair, index: pair.h1.candles.length - 1, regime, fundingRate, oiChangePct });
    })
    .sort((a, b) => b.score - a.score);

  const ranked: Candidate[] = [];
  for (const c of scored) {
    const metrics = { score: c.score, ...c.scoreBreakdown, ...check(c.score, config.rank.minScore, 'min', 'score') };
    if (c.score < config.rank.minScore) rec.reject('rank', c.instId, 'SCORE_LOW', `Score ${c.score} is below ${config.rank.minScore}`, metrics);
    else if (ranked.length >= config.rank.topN) rec.reject('rank', c.instId, 'NOT_TOP_N', `Score ${c.score} is outside the top ${config.rank.topN}`, metrics);
    else {
      rec.pass('rank', c.instId, 'RANKED', `Ranked #${ranked.length + 1} with score ${c.score}`, metrics);
      ranked.push(c);
    }
  }
  return ranked;
}
