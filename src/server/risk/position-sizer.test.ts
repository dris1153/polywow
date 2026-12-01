import { describe, expect, it } from 'vitest';
import { floorToLot, sizePosition, type SizeInput } from './position-sizer';

const base: SizeInput = { equity: 10_000, availBal: 10_000, entry: 100, stopLoss: 98, ctVal: 1, lotSz: 1, minSz: 1, sizeMult: 1, openNotional: 0 };

describe('floorToLot', () => {
  it('rounds down to the lot without float noise', () => {
    expect(floorToLot(0.3, 0.1)).toBe(0.3);
    expect(floorToLot(0.29, 0.1)).toBe(0.2);
    expect(floorToLot(7.9, 1)).toBe(7);
    expect(floorToLot(0.0449, 0.01)).toBe(0.04);
  });
});

describe('sizePosition', () => {
  it('risks 1% of equity: 100 USDT over a 2 USDT stop is 50 contracts', () => {
    expect(sizePosition(base)).toEqual({ ok: true, contracts: 50, notional: 5000, margin: 5000 / 3, riskUsd: 100 });
  });

  it('halves the size for the AI reduce verdict and sizes shorts by the same distance', () => {
    expect(sizePosition({ ...base, sizeMult: 0.5 })).toMatchObject({ ok: true, contracts: 25, riskUsd: 50 });
    expect(sizePosition({ ...base, stopLoss: 102 })).toMatchObject({ ok: true, contracts: 50 });
  });

  it('accounts for the contract value and rounds down to the lot size', () => {
    expect(sizePosition({ ...base, ctVal: 0.1, stopLoss: 97, lotSz: 1 })).toMatchObject({ ok: true, contracts: 333 }); // 100 / (3 x 0.1) = 333.3
  });

  it('caps a single position at 1x equity notional', () => {
    const r = sizePosition({ ...base, stopLoss: 99.5 }); // risk sizing says 200 contracts = 20000 notional
    expect(r).toMatchObject({ ok: true, contracts: 100, notional: 10_000 });
  });

  it('rejects below the minimum size', () => {
    expect(sizePosition({ ...base, equity: 100, stopLoss: 90, availBal: 100 })).toMatchObject({ ok: false, reasonCode: 'SIZE_BELOW_MIN' });
  });

  it('rejects when total notional would exceed 3x equity', () => {
    expect(sizePosition({ ...base, openNotional: 28_000 })).toMatchObject({ ok: false, reasonCode: 'EXPOSURE_LIMIT' });
    expect(sizePosition({ ...base, openNotional: 25_000 })).toMatchObject({ ok: true }); // exactly 30000
  });

  it('rejects when margin exceeds 90% of the available balance', () => {
    expect(sizePosition({ ...base, availBal: 1000 })).toMatchObject({ ok: false, reasonCode: 'INSUFFICIENT_MARGIN' });
  });
});
