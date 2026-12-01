import type { Candle } from '../okx/okx-types';

const H1 = 3_600_000;
const DAY = 24 * H1;
const WEEKS_PER_YEAR = 52;
const Z90 = 1.64;

/** Fixed, pre-registered rules (see the research log in the phase 4 plan); there is deliberately no grid. */
export interface XsConfig {
  lookbackDays: number;
  rebalanceDays: number;
  quantile: number;
  minPerSide: number;
  minEligible: number;
  minDailyVolUsd: number;
  lowLiquidityUsd: number;
  takerFee: number;
  slippage: number;
  lowLiquiditySlippage: number;
  /** Share of equity per side (gross exposure = 2 x this). */
  sidePct: number;
}

// Funding is not modelled: with equal weights and counts per side, what longs pay equals what shorts receive at equal rates,
// so the balanced book is funding-neutral. Cross-sectional funding differences are ignored.

export const xsConfig: XsConfig = {
  lookbackDays: 14,
  rebalanceDays: 7,
  quantile: 0.2,
  minPerSide: 3,
  minEligible: 10,
  minDailyVolUsd: 5_000_000,
  lowLiquidityUsd: 50_000_000,
  takerFee: 0.0005,
  slippage: 0.0005,
  lowLiquiditySlippage: 0.001,
  sidePct: 0.5,
};

export interface XsPair {
  instId: string;
  /** Contiguous 1H candles, ascending. */
  candles: Candle[];
}

/** What ranks the pairs. Momentum is the frozen default; a research hypothesis can bring its own score and funding model. */
export interface XsSignal {
  /** Higher = more long. undefined when the pair cannot be ranked at t. */
  score(p: Indexed, t: number): number | undefined;
  /** Funding earned by a LONG leg over (t, t+step] as a fraction of notional (negative = it pays); shorts get the opposite sign. */
  longFunding?(p: Indexed, t: number, step: number): number | undefined;
}

export interface XsPeriod {
  startTs: number;
  endTs: number;
  eligible: number;
  longs: string[];
  shorts: string[];
  /** Weighted contribution of each side before costs, as a fraction of equity. */
  longGross: number;
  shortGross: number;
  cost: number;
  /** Funding earned by the book over the week (only when the signal models it); already inside `net`. */
  funding?: number;
  net: number;
  /** Positions opened or closed at the start of this period. */
  tradedLegs: number;
}

export interface Indexed {
  instId: string;
  closeByTs: Map<number, number>;
  volByTs: Map<number, number>;
}

export const indexPair = (p: XsPair): Indexed => ({
  instId: p.instId,
  closeByTs: new Map(p.candles.map((c) => [c.ts, c.close])),
  volByTs: new Map(p.candles.map((c) => [c.ts, c.volQuote])),
});

/** Price at time t = close of the 1H bar that ends at t. */
export const priceAt = (p: Indexed, t: number) => p.closeByTs.get(t - H1);

function trailingDailyVol(p: Indexed, t: number, days: number): number | null {
  let sum = 0;
  let n = 0;
  for (let ts = t - days * DAY; ts < t; ts += H1) {
    const v = p.volByTs.get(ts);
    if (v !== undefined) {
      sum += v;
      n++;
    }
  }
  // Require essentially complete data so a pair is only ranked when its history really covers the lookback.
  return n >= days * 24 * 0.98 ? sum / days : null;
}

export const momentumSignal = (cfg: XsConfig = xsConfig): XsSignal => ({
  score: (p, t) => {
    const now = priceAt(p, t);
    const before = priceAt(p, t - cfg.lookbackDays * DAY);
    return now === undefined || before === undefined ? undefined : now / before - 1;
  },
});

export interface RankedPair {
  id: string;
  /** The signal's score (the lookback return for momentum). */
  ret: number;
  vol: number;
  p: Indexed;
}

export interface Book {
  /** Every liquid, fully covered pair at t, strongest first. */
  ranked: RankedPair[];
  /** Empty when fewer than `minEligible` pairs qualify (stay flat). */
  longs: RankedPair[];
  shorts: RankedPair[];
}

/** The one place that decides what to hold at time t; shared by the backtest and the live executor. */
export function selectBook(indexed: Indexed[], t: number, cfg: XsConfig = xsConfig, signal: XsSignal = momentumSignal(cfg)): Book {
  const ranked: RankedPair[] = [];
  for (const p of indexed) {
    const score = signal.score(p, t);
    const vol = trailingDailyVol(p, t, cfg.lookbackDays);
    if (score === undefined || vol === null || vol < cfg.minDailyVolUsd) continue;
    ranked.push({ id: p.instId, ret: score, vol, p });
  }
  ranked.sort((a, b) => b.ret - a.ret);
  if (ranked.length < cfg.minEligible) return { ranked, longs: [], shorts: [] };
  const k = Math.max(cfg.minPerSide, Math.floor(ranked.length * cfg.quantile));
  return { ranked, longs: ranked.slice(0, k), shorts: ranked.slice(-k) };
}

export function runXsMomentum(pairs: XsPair[], from: number, to: number, cfg: XsConfig = xsConfig, signal: XsSignal = momentumSignal(cfg)): XsPeriod[] {
  const indexed = pairs.map(indexPair);
  const step = cfg.rebalanceDays * DAY;
  const periods: XsPeriod[] = [];
  let prevLongs = new Set<string>();
  let prevShorts = new Set<string>();
  let started = false;

  for (let t = Math.ceil(from / step) * step; t + step <= to; t += step) {
    const { ranked, longs, shorts } = selectBook(indexed, t, cfg, signal);

    // Leading weeks before enough history exists are not part of the strategy's life; later flat weeks are.
    if (!started && ranked.length < cfg.minEligible) continue;
    started = true;

    if (ranked.length < cfg.minEligible) {
      const flatCost = exitCost(prevLongs, prevShorts, cfg);
      periods.push({ startTs: t, endTs: t + step, eligible: ranked.length, longs: [], shorts: [], longGross: 0, shortGross: 0, cost: flatCost, net: -flatCost, tradedLegs: prevLongs.size + prevShorts.size });
      prevLongs = new Set();
      prevShorts = new Set();
      continue;
    }

    const w = cfg.sidePct / longs.length;

    const legReturn = (r: RankedPair) => {
      const end = priceAt(r.p, t + step);
      const start = priceAt(r.p, t);
      return end === undefined || start === undefined ? 0 : end / start - 1; // a missing exit price counts as flat
    };
    const slip = (vol: number) => (vol < cfg.lowLiquidityUsd ? cfg.lowLiquiditySlippage : cfg.slippage);

    let cost = 0;
    let traded = 0;
    const sideCost = (side: typeof longs, prev: Set<string>) => {
      for (const r of side) if (!prev.has(r.id)) { cost += w * (cfg.takerFee + slip(r.vol)); traded++; }
    };
    sideCost(longs, prevLongs);
    sideCost(shorts, prevShorts);
    const volOf = new Map(ranked.map((r) => [r.id, r.vol]));
    const closeLegs = (prev: Set<string>, now: typeof longs) => {
      const keep = new Set(now.map((r) => r.id));
      for (const id of prev) if (!keep.has(id)) { cost += w * (cfg.takerFee + slip(volOf.get(id) ?? 0)); traded++; }
    };
    closeLegs(prevLongs, longs);
    closeLegs(prevShorts, shorts);

    const longGross = longs.reduce((a, r) => a + w * legReturn(r), 0);
    const shortGross = shorts.reduce((a, r) => a - w * legReturn(r), 0);
    const earned = (r: RankedPair) => signal.longFunding?.(r.p, t, step) ?? 0;
    const funding = signal.longFunding ? longs.reduce((a, r) => a + w * earned(r), 0) - shorts.reduce((a, r) => a + w * earned(r), 0) : undefined;
    periods.push({
      startTs: t, endTs: t + step, eligible: ranked.length, longs: longs.map((r) => r.id), shorts: shorts.map((r) => r.id), longGross, shortGross, cost,
      ...(funding === undefined ? {} : { funding }), net: longGross + shortGross + (funding ?? 0) - cost, tradedLegs: traded,
    });
    prevLongs = new Set(longs.map((r) => r.id));
    prevShorts = new Set(shorts.map((r) => r.id));
  }
  return periods;
}

/** Cost of closing everything when the portfolio goes flat; unknown liquidity is charged the higher slippage. */
function exitCost(longs: Set<string>, shorts: Set<string>, cfg: XsConfig): number {
  const legs = longs.size + shorts.size;
  return legs === 0 ? 0 : (cfg.sidePct / Math.max(1, longs.size)) * legs * (cfg.takerFee + cfg.lowLiquiditySlippage);
}

export interface XsMetrics {
  periods: number;
  tradedPeriods: number;
  meanNet: number;
  stdNet: number;
  lowerBound90: number;
  sharpe: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  hitRate: number;
  avgLongGross: number;
  avgShortGross: number;
  avgCost: number;
  avgTradedLegs: number;
  medianEligible: number;
}

export function xsMetrics(periods: XsPeriod[]): XsMetrics {
  const n = periods.length;
  const mean = (f: (p: XsPeriod) => number) => (n ? periods.reduce((a, p) => a + f(p), 0) / n : 0);
  const m = mean((p) => p.net);
  const variance = n > 1 ? periods.reduce((a, p) => a + (p.net - m) ** 2, 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  let equity = 1;
  let peak = 1;
  let maxDd = 0;
  for (const p of periods) {
    equity *= 1 + p.net;
    peak = Math.max(peak, equity);
    maxDd = Math.max(maxDd, (peak - equity) / peak);
  }
  const eligible = periods.map((p) => p.eligible).sort((a, b) => a - b);
  return {
    periods: n,
    tradedPeriods: periods.filter((p) => p.longs.length > 0).length,
    meanNet: m,
    stdNet: sd,
    lowerBound90: n > 1 ? m - Z90 * (sd / Math.sqrt(n)) : 0,
    sharpe: sd === 0 ? 0 : (m / sd) * Math.sqrt(WEEKS_PER_YEAR),
    totalReturnPct: (equity - 1) * 100,
    maxDrawdownPct: maxDd * 100,
    hitRate: n ? periods.filter((p) => p.net > 0).length / n : 0,
    avgLongGross: mean((p) => p.longGross),
    avgShortGross: mean((p) => p.shortGross),
    avgCost: mean((p) => p.cost),
    avgTradedLegs: mean((p) => p.tradedLegs),
    medianEligible: eligible[Math.floor(n / 2)] ?? 0,
  };
}

export interface XsGateCheck {
  name: string;
  value: number;
  threshold: number;
  pass: boolean;
}

/** Pre-registered criteria; windows are consecutive 2-month slices used only for a stability check. */
export function evaluateXsGate(periods: XsPeriod[]): { status: 'PASS' | 'FAIL'; checks: XsGateCheck[]; windows: { from: number; to: number; netPct: number; periods: number }[] } {
  const m = xsMetrics(periods);
  const windows: { from: number; to: number; netPct: number; periods: number }[] = [];
  const span = 60 * DAY;
  const start = periods[0]?.startTs ?? 0;
  const end = periods.at(-1)?.endTs ?? 0;
  for (let from = start; from + span <= end; from += span) {
    const slice = periods.filter((p) => p.startTs >= from && p.startTs < from + span);
    windows.push({ from, to: from + span, netPct: (slice.reduce((a, p) => a * (1 + p.net), 1) - 1) * 100, periods: slice.length });
  }
  const profitableShare = windows.length ? windows.filter((w) => w.netPct > 0).length / windows.length : 0;
  const checks: XsGateCheck[] = [
    { name: 'Periods', value: m.periods, threshold: 60, pass: m.periods >= 60 },
    { name: 'Annualized Sharpe', value: m.sharpe, threshold: 1, pass: m.sharpe >= 1 },
    { name: 'Mean weekly net return lower bound 90%', value: m.lowerBound90, threshold: 0, pass: m.lowerBound90 > 0 },
    { name: 'Max drawdown %', value: m.maxDrawdownPct, threshold: 20, pass: m.maxDrawdownPct <= 20 },
    { name: 'Profitable 2-month windows share', value: profitableShare, threshold: 0.6, pass: profitableShare >= 0.6 },
    { name: 'Median eligible pairs', value: m.medianEligible, threshold: 20, pass: m.medianEligible >= 20 },
  ];
  return { status: checks.every((c) => c.pass) ? 'PASS' : 'FAIL', checks, windows };
}
