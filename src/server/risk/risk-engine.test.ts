import { describe, expect, it } from 'vitest';
import { assessEntry, type RiskInput } from './risk-engine';

const input: RiskInput = {
  instId: 'ETH-USDT-SWAP', entry: 100, stopLoss: 98, direction: 'long', sizeMult: 1,
  account: { equity: 10_000, availBal: 10_000, dayStartEquity: 10_000, peakEquity: 10_000 },
  open: [], spec: { ctVal: 1, lotSz: 1, minSz: 1 }, limits: { maxPositions: 3, dailyLossPct: 3, drawdownPct: 10 },
};

describe('assessEntry', () => {
  it('sizes a clean entry', () => {
    expect(assessEntry(input)).toMatchObject({ ok: true, contracts: 50 });
  });

  it('counts the notional of what is already open', () => {
    const open = [{ instId: 'BTC-USDT-SWAP', notional: 28_000 }];
    expect(assessEntry({ ...input, open })).toMatchObject({ ok: false, reasonCode: 'EXPOSURE_LIMIT' });
  });

  it('rejects a second position on the same instrument and a full portfolio', () => {
    expect(assessEntry({ ...input, open: [{ instId: 'ETH-USDT-SWAP', notional: 1 }] })).toMatchObject({ ok: false, reasonCode: 'HAS_POSITION' });
    const three = ['A', 'B', 'C'].map((s) => ({ instId: `${s}-USDT-SWAP`, notional: 1 }));
    expect(assessEntry({ ...input, open: three })).toMatchObject({ ok: false, reasonCode: 'PORTFOLIO_FULL' });
  });

  it('halts on the daily loss and on drawdown', () => {
    expect(assessEntry({ ...input, account: { ...input.account, equity: 9_600 } })).toMatchObject({ ok: false, reasonCode: 'TRADING_HALTED' });
    expect(assessEntry({ ...input, account: { ...input.account, equity: 9_800, peakEquity: 11_000 } })).toMatchObject({ ok: false, reasonCode: 'TRADING_HALTED' });
  });

  it('rejects a stop that sits near the liquidation price', () => {
    expect(assessEntry({ ...input, stopLoss: 70 })).toMatchObject({ ok: false, reasonCode: 'SL_BEYOND_LIQUIDATION' });
  });
});
