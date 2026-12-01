import type { Regime } from '../../shared/decision-types';
import { checkEntryAllowed, evaluateHalt, type PortfolioState } from '../risk/portfolio-limits';
import { applyFilters } from '../strategy/signal-filters';
import { scoreSetup } from '../strategy/setup-scoring';
import type { RawSetup } from '../strategy/setup-detectors';
import type { StrategyConfig } from '../strategy/strategy-config';
import { defaultCostModel, simulateTrade, type CostModel } from './fill-simulator';
import { equityFactor, type Trade } from './performance-metrics';
import { regimeAt, type RawSignal, type RegimeTimeline } from './signal-generator';

const DAY_MS = 86_400_000;

/** The knobs the walk-forward grid sweeps; everything else comes from strategy-config. */
export interface Combo {
  minScore: number;
  /** Overrides each setup's own reward multiple when set. */
  rewardR?: number;
  regimeMode: 'strict' | 'off';
  setups: 'pullback' | 'breakout' | 'both';
}

export interface SimulationOptions {
  cfg: StrategyConfig;
  cost?: CostModel;
  timeline: RegimeTimeline;
  /** After a drawdown halt, trading resumes this many days later (stand-in for the manual resume). */
  drawdownResumeDays?: number;
}

export interface SimulationResult {
  trades: Trade[];
  halts: number;
  unfilled: number;
}

function withReward(setup: RawSetup, rewardR: number | undefined): RawSetup {
  if (rewardR === undefined) return setup;
  const risk = Math.abs(setup.entry - setup.stopLoss);
  const takeProfit = setup.direction === 'long' ? setup.entry + rewardR * risk : setup.entry - rewardR * risk;
  return { ...setup, rr: rewardR, takeProfit };
}

/**
 * Replays the live decision pipeline over [from, to): per hour filter -> score -> rank top N -> enter in score order while the
 * portfolio allows. Funding and open-interest score terms are unavailable historically and count as 0 (conservative).
 */
export function simulatePortfolio(signals: RawSignal[], combo: Combo, from: number, to: number, opts: SimulationOptions): SimulationResult {
  const { cfg, timeline } = opts;
  const cost = opts.cost ?? defaultCostModel;
  const resumeMs = (opts.drawdownResumeDays ?? 7) * DAY_MS;

  const byHour = new Map<number, RawSignal[]>();
  for (const s of signals) {
    if (s.closeTs < from || s.closeTs >= to) continue;
    const list = byHour.get(s.closeTs);
    if (list) list.push(s);
    else byHour.set(s.closeTs, [s]);
  }

  const trades: Trade[] = [];
  const open: { instId: string; until: number; exitTs: number; factor: number }[] = [];
  let equity = 1;
  let peak = 1;
  let dayStart = 1;
  let day = -1;
  let haltedUntil = 0;
  let halts = 0;
  let unfilled = 0;

  for (const ts of [...byHour.keys()].sort((a, b) => a - b)) {
    for (let k = open.length - 1; k >= 0; k--) {
      const o = open[k]!;
      if (o.until > ts) continue;
      if (o.exitTs <= ts) {
        equity *= o.factor;
        peak = Math.max(peak, equity);
      }
      open.splice(k, 1);
    }
    if (Math.floor(ts / DAY_MS) !== day) {
      day = Math.floor(ts / DAY_MS);
      dayStart = equity;
    }
    if (ts < haltedUntil) continue;
    if (haltedUntil !== 0) {
      peak = equity; // manual resume re-baselines the peak
      haltedUntil = 0;
    }

    const regime = regimeAt(timeline, ts);
    const ranked = rankHour(byHour.get(ts)!, combo, regime, cfg);

    for (const { signal, setup, score } of ranked) {
      const state: PortfolioState = { openInstIds: open.map((o) => o.instId), equity, dayStartEquity: dayStart, peakEquity: peak };
      const halt = evaluateHalt(state, cfg.limits);
      if (halt?.startsWith('Drawdown')) {
        halts++;
        haltedUntil = ts + resumeMs;
        break;
      }
      if (!checkEntryAllowed(state, setup.instId, cfg.limits).ok) continue;

      const { pair, index } = signal;
      const sim = simulateTrade({ candles: pair.ctx.h1.candles, barMs: pair.barMs, signalIndex: index, direction: setup.direction, entry: setup.entry, stopLoss: setup.stopLoss, rewardR: setup.rr, fundingByTs: pair.funding, lowLiquidity: pair.lowLiquidity }, cost);
      if (sim.filled === 'open') continue;
      if (!sim.filled) {
        unfilled++;
        open.push({ instId: setup.instId, until: sim.occupiedUntilTs, exitTs: sim.occupiedUntilTs, factor: 1 });
        continue;
      }
      const trade: Trade = {
        instId: setup.instId, setup: setup.setup, direction: setup.direction, score, signalTs: ts,
        entryTs: sim.entryTs, exitTs: sim.exitTs, exitReason: sim.exitReason, grossR: sim.grossR, costR: sim.costR, netR: sim.netR, riskFrac: sim.riskFrac,
      };
      trades.push(trade);
      open.push({ instId: setup.instId, until: sim.occupiedUntilTs, exitTs: sim.exitTs, factor: equityFactor(trade) });
    }
  }
  return { trades, halts, unfilled };
}

function rankHour(signals: RawSignal[], combo: Combo, regime: Regime, cfg: StrategyConfig) {
  const tradeable = regime === 'bull' || regime === 'bear';
  if (combo.regimeMode === 'strict' && !tradeable) return [];

  // One setup per pair and bar; pullback has priority over breakout, as in the live detector order.
  const chosen = new Map<string, RawSignal>();
  for (const s of signals) {
    if ((combo.setups === 'pullback' && s.setup.setup !== 'trend_pullback') || (combo.setups === 'breakout' && s.setup.setup !== 'breakout')) continue;
    const prev = chosen.get(s.pair.instId);
    if (!prev || (s.setup.setup === 'trend_pullback' && prev.setup.setup === 'breakout')) chosen.set(s.pair.instId, s);
  }

  const scored: { signal: RawSignal; setup: RawSetup; score: number }[] = [];
  for (const signal of chosen.values()) {
    const setup = withReward(signal.setup, combo.rewardR);
    // With the regime filter off the direction check must not reject: present a regime aligned with the trade.
    const filterRegime: Regime = combo.regimeMode === 'off' ? (setup.direction === 'long' ? 'bull' : 'bear') : regime;
    const reject = applyFilters(setup, { pair: signal.pair.ctx, index: signal.index, regime: filterRegime, portfolio: { openInstIds: [] }, limits: cfg.limits, fundingRate: null }, cfg.filters);
    if (reject) continue;
    const score = scoreSetup(setup, { pair: signal.pair.ctx, index: signal.index, regime, fundingRate: null, oiChangePct: null }).score;
    if (score >= combo.minScore) scored.push({ signal, setup, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, cfg.rank.topN);
}
