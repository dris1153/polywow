import { describe, expect, it } from 'vitest';
import { buildPath, pairContextFrom } from '../strategy/candle-fixtures';
import { strategyConfig } from '../strategy/strategy-config';
import { defaultCostModel } from './fill-simulator';
import { simulatePortfolio, type Combo } from './portfolio-simulator';
import { generateSignals, regimeAt, type PairData, type RegimeTimeline } from './signal-generator';
import { defaultCombo, gridCombos, runWalkForward } from './walk-forward';

// One pullback in a 4H uptrend (found by search, see candle-fixtures) followed by a strong rally so the trade resolves at its target.
const withRally = () =>
  buildPath(0, 1000, [{ bars: 393, drift: 0.002, noise: 0.003 }, { bars: 5, drift: -0.006 }, { bars: 2, drift: 0.006 }, { bars: 80, drift: 0.004 }]);

const timelineOf = (regime: RegimeTimeline['regime'][number]): RegimeTimeline => ({ closeTs: [0], regime: [regime] });
const pairOf = (instId: string, candles = withRally()): PairData => ({ instId, barMs: 3_600_000, ctx: pairContextFrom(candles), lowLiquidity: false, funding: new Map() });
const HOUR = 3_600_000;
const END = 10_000 * HOUR;
const combo: Combo = { ...defaultCombo(strategyConfig), minScore: 0 };
const run = (pairs: PairData[], c: Combo, regime: RegimeTimeline['regime'][number] = 'bull', cfg = strategyConfig) =>
  simulatePortfolio(generateSignals(pairs, cfg), c, 0, END, { cfg, timeline: timelineOf(regime), cost: { ...defaultCostModel, fallbackFundingPer8h: 0 } });

describe('simulatePortfolio', () => {
  it('turns a signal into a resolved trade that starts after the signal candle and wins on the rally', () => {
    const { trades } = run([pairOf('A-USDT-SWAP')], combo);
    expect(trades.length).toBeGreaterThan(0);
    const first = trades[0]!;
    expect(first.entryTs).toBeGreaterThan(first.signalTs);
    expect(first.exitTs).toBeGreaterThan(first.entryTs);
    expect(first.direction).toBe('long');
    expect(trades.some((t) => t.netR > 0)).toBe(true);
  });

  it('never holds two positions in the same instrument at once', () => {
    const { trades } = run([pairOf('A-USDT-SWAP')], combo);
    const sorted = [...trades].sort((a, b) => a.entryTs - b.entryTs);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.signalTs).toBeGreaterThanOrEqual(sorted[i - 1]!.exitTs);
  });

  it('respects max open positions and top-N ranking when many pairs signal together', () => {
    const pairs = ['A', 'B', 'C', 'D', 'E'].map((x) => pairOf(`${x}-USDT-SWAP`));
    const open = (cfg: typeof strategyConfig) => {
      const { trades } = run(pairs, combo, 'bull', cfg);
      const atSignal = trades.filter((t) => t.signalTs === trades[0]!.signalTs);
      return atSignal.length;
    };
    expect(open(strategyConfig)).toBeLessThanOrEqual(strategyConfig.rank.topN);
    expect(open({ ...strategyConfig, limits: { ...strategyConfig.limits, maxPositions: 2 } })).toBe(2);
  });

  it('strict regime mode blocks chop and wrong-direction regimes; off mode ignores them', () => {
    const pairs = [pairOf('A-USDT-SWAP')];
    expect(run(pairs, combo, 'chop').trades).toHaveLength(0);
    expect(run(pairs, combo, 'bear').trades).toHaveLength(0); // long setups against a bear regime
    expect(run(pairs, { ...combo, regimeMode: 'off' }, 'chop').trades.length).toBeGreaterThan(0);
  });

  it('honours the setup mask, the score threshold and the reward override', () => {
    const pairs = [pairOf('A-USDT-SWAP')];
    expect(run(pairs, { ...combo, setups: 'breakout' }).trades.every((t) => t.setup === 'breakout')).toBe(true);
    expect(run(pairs, { ...combo, minScore: 101 }).trades).toHaveLength(0);
    const base = run(pairs, combo).trades;
    const wide = run(pairs, { ...combo, rewardR: 3 }).trades;
    expect(wide.map((t) => t.grossR)).not.toEqual(base.map((t) => t.grossR));
  });

  it('is deterministic and does not look beyond the requested window', () => {
    const pairs = [pairOf('A-USDT-SWAP')];
    expect(run(pairs, combo).trades).toEqual(run(pairs, combo).trades);
    const none = simulatePortfolio(generateSignals(pairs, strategyConfig), combo, 0, 1000 * HOUR, { cfg: strategyConfig, timeline: timelineOf('bull') });
    expect(none.trades.every((t) => t.signalTs < 1000 * HOUR)).toBe(true);
  });
});

describe('regimeAt', () => {
  const tl: RegimeTimeline = { closeTs: [10, 20, 30], regime: ['bull', 'bear', 'chop'] };
  it('returns the regime known at that time, never a future one', () => {
    expect(regimeAt(tl, 5)).toBe('unknown');
    expect(regimeAt(tl, 10)).toBe('bull');
    expect(regimeAt(tl, 29)).toBe('bear');
    expect(regimeAt(tl, 1000)).toBe('chop');
  });
});

describe('runWalkForward', () => {
  // ~13 months of repeating trend+pullback cycles on one pair that also serves as the BTC regime source.
  const cycle = [{ bars: 150, drift: 0.0015, noise: 0.004 }, { bars: 5, drift: -0.006 }, { bars: 2, drift: 0.006 }];
  const candles = buildPath(0, 1000, Array.from({ length: 60 }, () => cycle).flat());
  const pair = pairOf('BTC-USDT-SWAP', candles);
  const signals = generateSignals([pair], strategyConfig);
  const timeline = (() => {
    const closeTs = pair.ctx.h4.candles.map((c) => c.ts + 4 * HOUR);
    return { closeTs, regime: closeTs.map(() => 'bull' as const) };
  })();
  const range = { from: 400 * HOUR, to: candles.length * HOUR };
  const sim = { cfg: strategyConfig, timeline };
  const opts = { trainMonths: 3, testMonths: 1, stepMonths: 1, minTrainTrades: 5 };

  it('builds consecutive folds whose test window starts exactly where training ends', () => {
    const wf = runWalkForward(signals, range, sim, opts);
    expect(wf.folds.length).toBeGreaterThan(3);
    for (const f of wf.folds) {
      expect(f.testFrom).toBe(f.trainTo);
      expect(f.testTo - f.testFrom).toBe(30 * 24 * HOUR);
    }
    for (let i = 1; i < wf.folds.length; i++) expect(wf.folds[i]!.trainFrom - wf.folds[i - 1]!.trainFrom).toBe(30 * 24 * HOUR);
    expect(wf.combosPerFold).toBe(gridCombos().length);
  });

  it('only elects combos from the grid (or the default) and is reproducible', () => {
    const a = runWalkForward(signals, range, sim, opts);
    const b = runWalkForward(signals, range, sim, opts);
    expect(a).toEqual(b);
    const allowed = [defaultCombo(strategyConfig), ...gridCombos()].map((c) => JSON.stringify(c));
    for (const f of a.folds) expect(allowed).toContain(JSON.stringify(f.chosen));
    expect(a.pooledDefault.trades).toBeGreaterThan(0);
    expect(a.pooledDefault.trades).toBe(a.folds.reduce((n, f) => n + f.defaultTest.trades, 0));
  });
});
