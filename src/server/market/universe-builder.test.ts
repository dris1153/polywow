import { describe, expect, it } from 'vitest';
import { CycleRecorder } from '../engine/cycle-recorder';
import type { Instrument, Ticker } from '../okx/okx-types';
import { strategyConfig as cfg } from '../strategy/strategy-config';
import { buildLiquidUniverse } from './universe-builder';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

const inst = (instId: string, over: Partial<Instrument> = {}): Instrument => ({
  instId, ctVal: 1, ctValCcy: 'X', ctType: 'linear', instCategory: '1', lotSz: 1, minSz: 1, maxMktSz: null, tickSz: 0.1, settleCcy: 'USDT', state: 'live', listTime: NOW - 400 * DAY, maxLever: 50, ...over,
});
const tick = (instId: string, over: Partial<Ticker> = {}): Ticker => ({ instId, last: 10, bidPx: 9.999, askPx: 10.001, volContracts24h: 5_000_000, ts: NOW, ...over });

function run(instruments: Instrument[], tickers: Ticker[], topN = 80) {
  const rec = new CycleRecorder('c1', 'demo', () => NOW);
  const liquid = buildLiquidUniverse(instruments, tickers, { ...cfg, liquidity: { ...cfg.liquidity, topN } }, NOW, rec);
  const reasons = Object.fromEntries(rec.events.filter((e) => e.outcome === 'reject').map((e) => [e.instId, e.reasonCode]));
  return { liquid, rec, reasons };
}

describe('buildLiquidUniverse', () => {
  it('rejects every kind of ineligible instrument with its own reason', () => {
    const instruments = [
      inst('GOOD-USDT-SWAP'),
      inst('SUSPENDED-USDT-SWAP', { state: 'suspend' }),
      inst('NEW-USDT-SWAP', { listTime: NOW - 5 * DAY }),
      inst('NOTICKER-USDT-SWAP'),
      inst('THIN-USDT-SWAP'),
      inst('WIDE-USDT-SWAP'),
      inst('BTC-USD-SWAP', { settleCcy: 'USD', ctType: 'inverse' }),
      inst('AAPL-USDT-SWAP', { instCategory: '3' }),
    ];
    const tickers = [
      tick('GOOD-USDT-SWAP'),
      tick('SUSPENDED-USDT-SWAP'),
      tick('NEW-USDT-SWAP'),
      tick('THIN-USDT-SWAP', { volContracts24h: 1000 }),
      tick('WIDE-USDT-SWAP', { bidPx: 9.9, askPx: 10.1 }),
    ];
    const { liquid, reasons, rec } = run(instruments, tickers);

    expect(liquid.map((l) => l.instrument.instId)).toEqual(['GOOD-USDT-SWAP']);
    expect(reasons).toEqual({
      'SUSPENDED-USDT-SWAP': 'NOT_LIVE',
      'NEW-USDT-SWAP': 'NEW_LISTING',
      'NOTICKER-USDT-SWAP': 'NO_TICKER',
      'THIN-USDT-SWAP': 'LOW_VOLUME',
      'WIDE-USDT-SWAP': 'WIDE_SPREAD',
    });
    // Inverse and stock-token contracts are outside the universe entirely: no event, not even a rejection.
    expect(rec.events.some((e) => e.instId === 'BTC-USD-SWAP' || e.instId === 'AAPL-USDT-SWAP')).toBe(false);
    expect(rec.counts.universe).toEqual({ in: 6, pass: 3 });
    expect(rec.counts.liquidity.in).toBe(rec.counts.universe.pass);
  });

  it('computes quote volume as contracts x ctVal x price and ranks by it', () => {
    const instruments = [inst('A-USDT-SWAP', { ctVal: 0.01 }), inst('B-USDT-SWAP'), inst('C-USDT-SWAP')];
    const tickers = [
      tick('A-USDT-SWAP', { last: 1000, volContracts24h: 3_000_000 }), // 30,000,000 USDT
      tick('B-USDT-SWAP', { volContracts24h: 4_000_000 }), // 40,000,000
      tick('C-USDT-SWAP', { volContracts24h: 2_500_000 }), // 25,000,000
    ];
    const { liquid, reasons } = run(instruments, tickers, 2);
    expect(liquid.map((l) => l.instrument.instId)).toEqual(['B-USDT-SWAP', 'A-USDT-SWAP']);
    expect(liquid[1]!.quoteVolUsd24h).toBe(30_000_000);
    expect(reasons).toEqual({ 'C-USDT-SWAP': 'NOT_TOP_VOLUME' });
  });
});
