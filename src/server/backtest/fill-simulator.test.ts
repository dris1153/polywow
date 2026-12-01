import { describe, expect, it } from 'vitest';
import { candle, HOUR } from '../strategy/candle-fixtures';
import { defaultCostModel, simulateTrade, type CostModel, type SimInput } from './fill-simulator';

// No funding unless a test asks for it, so expected costs are exact.
const cost: CostModel = { ...defaultCostModel, fallbackFundingPer8h: 0 };
const BASE = 1 * HOUR; // 01:00 UTC: the first funding settlement (08:00) is 7 bars away

const bar = (i: number, o: number, h: number, l: number, c: number) => candle(BASE + i * HOUR, o, h, l, c);
const flat = (i: number, price: number) => bar(i, price, price, price, price);

function longInput(candles: ReturnType<typeof bar>[], over: Partial<SimInput> = {}): SimInput {
  return { candles, signalIndex: 0, direction: 'long', entry: 100, stopLoss: 98, rewardR: 2, ...over };
}

const feeFrac = cost.makerFee + cost.takerFee + cost.exitSlippage;

describe('simulateTrade (long)', () => {
  it('fills after price trades through the entry and takes profit on a later bar', () => {
    const r = simulateTrade(longInput([flat(0, 101), bar(1, 101, 101.5, 99.5, 101), bar(2, 101, 105, 100.5, 104)]), cost);
    expect(r).toMatchObject({ filled: true, exitReason: 'TP', grossR: 2 });
    if (r.filled !== true) throw new Error('expected a filled trade');
    expect(r.entryTs).toBe(BASE + 2 * HOUR);
    expect(r.exitTs).toBe(BASE + 3 * HOUR);
    expect(r.costR).toBeCloseTo(feeFrac / (2 / 100), 10);
    expect(r.netR).toBeCloseTo(2 - r.costR, 10);
    expect(r.riskFrac).toBeCloseTo(0.02, 10);
  });

  it('does not fill when price only touches the entry (needs to trade through)', () => {
    const r = simulateTrade(longInput([flat(0, 101), bar(1, 101, 101, 100, 101), bar(2, 101, 102, 100, 101)]), cost);
    expect(r).toEqual({ filled: false, occupiedUntilTs: BASE + HOUR + 2 * HOUR });
  });

  it('stops out and charges costs on top of -1R', () => {
    const r = simulateTrade(longInput([flat(0, 101), bar(1, 101, 101, 99.5, 99.8), bar(2, 99.8, 100, 97.5, 98)]), cost);
    expect(r).toMatchObject({ filled: true, exitReason: 'SL', grossR: -1 });
    if (r.filled === true) expect(r.netR).toBeLessThan(-1);
  });

  it('exits a gapped stop at the open, not at the stop price', () => {
    const r = simulateTrade(longInput([flat(0, 101), bar(1, 101, 101, 99.5, 99.8), bar(2, 97, 99, 96, 98)]), cost);
    expect(r).toMatchObject({ exitReason: 'SL', grossR: -1.5 });
  });

  it('assumes the stop when stop and target are inside the same candle', () => {
    const r = simulateTrade(longInput([flat(0, 101), bar(1, 101, 101, 99.5, 99.8), bar(2, 99.8, 105, 97, 100)]), cost);
    expect(r).toMatchObject({ exitReason: 'SL' });
  });

  it('ignores the target on the fill bar but still honours the stop there', () => {
    const tpOnFillBar = simulateTrade(longInput([flat(0, 101), bar(1, 101, 105, 99.5, 104), bar(2, 104, 103.5, 103, 103)]), cost);
    expect(tpOnFillBar).toEqual({ filled: 'open' }); // the 105 high on the fill bar did not count as a target hit
    const stopOnFillBar = simulateTrade(longInput([flat(0, 101), bar(1, 101, 101, 97, 98)]), cost);
    expect(stopOnFillBar).toMatchObject({ filled: true, exitReason: 'SL' });
  });

  it('moves the stop to breakeven after +1R and exits flat when price returns', () => {
    const r = simulateTrade(longInput([flat(0, 101), bar(1, 101, 101, 99.5, 100.5), bar(2, 100.5, 102.5, 100.2, 102), bar(3, 102, 102, 99.9, 100)]), cost);
    expect(r).toMatchObject({ exitReason: 'BE', grossR: 0 });
    if (r.filled === true) expect(r.netR).toBeLessThan(0); // costs still apply
  });

  it('exits at the close after the time stop', () => {
    const quiet = [flat(0, 101), bar(1, 101, 101, 99.5, 100.2), ...Array.from({ length: 60 }, (_, k) => bar(2 + k, 100.2, 100.8, 99.5, 100.4))];
    const r = simulateTrade(longInput(quiet), cost);
    expect(r).toMatchObject({ filled: true, exitReason: 'TIME' });
    if (r.filled === true) expect(r.exitTs).toBe(BASE + (1 + cost.timeStopBars + 1) * HOUR);
  });

  it('reports open when the data ends before the trade resolves', () => {
    expect(simulateTrade(longInput([flat(0, 101), bar(1, 101, 101, 99.5, 100.2), bar(2, 100.2, 100.8, 99.5, 100.4)]), cost)).toEqual({ filled: 'open' });
    expect(simulateTrade(longInput([flat(0, 101)]), cost)).toEqual({ filled: 'open' });
  });
});

describe('simulateTrade (short)', () => {
  it('mirrors the long behaviour', () => {
    const input: SimInput = { candles: [flat(0, 99), bar(1, 99, 100.5, 98.5, 99), bar(2, 99, 99.5, 95, 96)], signalIndex: 0, direction: 'short', entry: 100, stopLoss: 102, rewardR: 2 };
    expect(simulateTrade(input, cost)).toMatchObject({ filled: true, exitReason: 'TP', grossR: 2 });
    const stopped: SimInput = { ...input, candles: [flat(0, 99), bar(1, 99, 100.5, 98.5, 99), bar(2, 99, 102.5, 98.8, 102)] };
    expect(simulateTrade(stopped, cost)).toMatchObject({ exitReason: 'SL', grossR: -1 });
  });
});

describe('funding costs', () => {
  const crossing = (over: Partial<SimInput>) =>
    longInput([flat(0, 101), bar(1, 101, 101.5, 99.5, 101), ...Array.from({ length: 12 }, (_, k) => bar(2 + k, 101, 101.5, 100.5, 101)), bar(14, 101, 105, 100.5, 104)], over);

  it('charges the cached rate: longs pay positive funding, shorts receive it', () => {
    const settlement = 8 * HOUR;
    const withRate = (direction: 'long' | 'short') =>
      simulateTrade(direction === 'long' ? crossing({ fundingByTs: new Map([[settlement, 0.001]]) }) : { ...crossing({ fundingByTs: new Map([[settlement, 0.001]]) }), direction: 'short', entry: 100, stopLoss: 102, candles: [flat(0, 99), bar(1, 99, 100.5, 98.5, 99), ...Array.from({ length: 12 }, (_, k) => bar(2 + k, 99, 99.5, 98.5, 99)), bar(14, 99, 99.5, 95, 96)] }, cost);
    const long = withRate('long');
    const short = withRate('short');
    if (long.filled !== true || short.filled !== true) throw new Error('expected filled trades');
    expect(long.costR).toBeCloseTo((feeFrac + 0.001) / 0.02, 10);
    expect(short.costR).toBeCloseTo((feeFrac - 0.001) / 0.02, 10);
  });

  it('charges the fallback as a cost for every settlement when funding is not cached', () => {
    const r = simulateTrade(crossing({}), { ...cost, fallbackFundingPer8h: 0.0001 });
    if (r.filled !== true) throw new Error('expected a filled trade');
    expect(r.costR).toBeCloseTo((feeFrac + 2 * 0.0001) / 0.02, 10); // settlements at 08:00 and 16:00 fall inside (entry, exit]
  });

  it('uses higher slippage for low-liquidity pairs', () => {
    const normal = simulateTrade(crossing({}), cost);
    const thin = simulateTrade(crossing({ lowLiquidity: true }), cost);
    if (normal.filled !== true || thin.filled !== true) throw new Error('expected filled trades');
    expect(thin.costR - normal.costR).toBeCloseTo((cost.lowLiquiditySlippage - cost.exitSlippage) / 0.02, 10);
  });
});

describe('market entry mode', () => {
  const market: CostModel = { ...cost, entryMode: 'market' };

  it('enters at the next open with adverse slippage and pays the taker fee on both sides', () => {
    const r = simulateTrade(longInput([flat(0, 101), bar(1, 100, 100.5, 99.5, 100.2), bar(2, 100.2, 106, 100, 105)]), market);
    if (r.filled !== true) throw new Error('expected a filled trade');
    const entry = 100 * (1 + cost.exitSlippage);
    const risk = entry - 98;
    expect(r.entryTs).toBe(BASE + 2 * HOUR);
    expect(r.exitReason).toBe('TP');
    expect(r.grossR).toBeCloseTo(2, 10); // target is 2R of the actual (slipped) risk
    expect(r.costR).toBeCloseTo((cost.takerFee + cost.takerFee + cost.exitSlippage) / (risk / entry), 10);
  });

  it('declines to enter when the next open is already beyond the stop', () => {
    const r = simulateTrade(longInput([flat(0, 101), bar(1, 97, 97.5, 96, 96.5), bar(2, 96.5, 97, 96, 96)]), market);
    expect(r.filled).toBe(false);
  });

  it('reports open when there is no next candle yet', () => {
    expect(simulateTrade(longInput([flat(0, 101)]), market)).toEqual({ filled: 'open' });
  });
});

describe('bar size', () => {
  it('scales entry, exit and expiry times with barMs (4H bars)', () => {
    const H4 = 4 * HOUR;
    const b = (i: number, o: number, h: number, l: number, c: number) => candle(i * H4, o, h, l, c);
    const r = simulateTrade({ candles: [b(0, 101, 101, 101, 101), b(1, 101, 101.5, 99.5, 101), b(2, 101, 105, 100.5, 104)], barMs: H4, signalIndex: 0, direction: 'long', entry: 100, stopLoss: 98, rewardR: 2 }, cost);
    expect(r).toMatchObject({ filled: true, exitReason: 'TP', entryTs: 2 * H4, exitTs: 3 * H4 });
    const missed = simulateTrade({ candles: [b(0, 101, 101, 101, 101), b(1, 101, 102, 100.5, 101), b(2, 101, 102, 100.5, 101), b(3, 101, 102, 100.5, 101)], barMs: H4, signalIndex: 0, direction: 'long', entry: 100, stopLoss: 98, rewardR: 2 }, cost);
    expect(missed).toEqual({ filled: false, occupiedUntilTs: H4 + 2 * H4 });
  });
});

