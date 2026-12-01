import { describe, expect, it } from 'vitest';
import { SCAN_STAGES } from '../../shared/decision-types';
import { CandleStore } from '../market/candle-store';
import type { Bar, Candle, FundingRate, Instrument, OpenInterest, Ticker } from '../okx/okx-types';
import { aggregate4h, buildPath, candle, HOUR, longPullbackFixture } from '../strategy/candle-fixtures';
import { strategyConfig } from '../strategy/strategy-config';
import { fundingPer8h, runScanCycle, type MarketPort, type ScanDeps } from './scan-cycle';

const H4 = 4 * HOUR;
const bullBtc4h = () => buildPath(0, 1000, [{ bars: 300, drift: 0.002, noise: 0.01 }], 7, H4);
const chopBtc4h = () => buildPath(0, 1000, [{ bars: 250, drift: 0.002, noise: 0.01 }, { bars: 24, drift: -0.003, noise: 0.004 }], 7, H4);
const plainUp1h = () => buildPath(0, 1000, [{ bars: 400, drift: 0.002, noise: 0.003 }], 11);
const NOW = 400 * HOUR + 10_000; // 10s after the close of 1H bar #399

const inst = (instId: string, over: Partial<Instrument> = {}): Instrument => ({
  instId, ctVal: 1, ctValCcy: 'X', ctType: 'linear', instCategory: '1', lotSz: 1, minSz: 1, maxMktSz: null, tickSz: 0.1, settleCcy: 'USDT', state: 'live', listTime: 0, maxLever: 50, ...over,
});
const tick = (instId: string, vol = 5_000_000): Ticker => ({ instId, last: 10, bidPx: 9.999, askPx: 10.001, volContracts24h: vol, ts: NOW });

/** Serves fixture candles like the exchange does: newest first, current candle unconfirmed. */
class FixtureMarket implements MarketPort {
  candleCalls: string[] = [];
  failInstruments = false;
  failFunding = false;
  oiCcy = 100;
  fundingIntervalMs = 8 * HOUR;
  constructor(private readonly series: Record<string, { '1H'?: Candle[]; '4H'?: Candle[] }>) {}

  async instruments() {
    if (this.failInstruments) throw new Error('exchange unavailable');
    return [inst('BTC-USDT-SWAP'), inst('PULL-USDT-SWAP'), inst('FLAT-USDT-SWAP'), inst('THIN-USDT-SWAP'), inst('NEWBIE-USDT-SWAP', { listTime: NOW - 3 * 86_400_000 })];
  }
  async tickers() {
    return ['BTC-USDT-SWAP', 'PULL-USDT-SWAP', 'FLAT-USDT-SWAP', 'NEWBIE-USDT-SWAP'].map((id) => tick(id)).concat(tick('THIN-USDT-SWAP', 10));
  }
  async candles(instId: string, bar: Bar, limit = 100): Promise<Candle[]> {
    this.candleCalls.push(`${instId}|${bar}`);
    const rows = this.series[instId]?.[bar as '1H' | '4H'];
    if (!rows) throw new Error(`no fixture for ${instId} ${bar}`);
    const last = rows.at(-1)!;
    const step = bar === '4H' ? H4 : HOUR;
    const forming = { ...candle(last.ts + step, last.close, last.close, last.close, last.close), confirmed: false };
    return [forming, ...[...rows].reverse()].slice(0, limit);
  }
  async fundingRate(instId: string): Promise<FundingRate> {
    if (this.failFunding) throw new Error('funding unavailable');
    return { instId, fundingRate: 0.00005, fundingTime: NOW, nextFundingTime: NOW + this.fundingIntervalMs };
  }
  async openInterest(): Promise<OpenInterest[]> {
    return [{ instId: 'PULL-USDT-SWAP', oi: 1, oiCcy: this.oiCcy, oiUsd: 1000 }];
  }
}

function setup(btc4h: Candle[], over: Partial<ScanDeps> = {}, pull4h?: Candle[]) {
  const pull1h = longPullbackFixture();
  const market = new FixtureMarket({
    'BTC-USDT-SWAP': { '1H': plainUp1h(), '4H': btc4h },
    'PULL-USDT-SWAP': { '1H': pull1h, '4H': pull4h ?? aggregate4h(pull1h) },
    'FLAT-USDT-SWAP': { '1H': plainUp1h(), '4H': aggregate4h(plainUp1h()) },
  });
  const deps: ScanDeps = {
    market,
    candleStore: new CandleStore(),
    state: { openInterestCcy: new Map(), snapshotAt: 0 },
    staleRetryDelayMs: 0,
    getOpenInstIds: async () => [],
    config: strategyConfig,
    env: 'demo',
    now: () => NOW,
    ...over,
  };
  return { market, deps };
}

const terminal = (events: { stage: string; instId: string | null; outcome: string; reasonCode: string }[], stage: string, instId: string) =>
  events.find((e) => e.stage === stage && e.instId === instId && (e.outcome === 'pass' || e.outcome === 'reject'));

describe('runScanCycle', () => {
  it('walks every stage in a bull regime and keeps the funnel consistent', async () => {
    const { deps } = setup(bullBtc4h());
    const { summary, events } = await runScanCycle(deps);

    expect(summary.regime).toBe('bull');
    expect(terminal(events, 'universe', 'NEWBIE-USDT-SWAP')?.reasonCode).toBe('NEW_LISTING');
    expect(terminal(events, 'liquidity', 'THIN-USDT-SWAP')?.reasonCode).toBe('LOW_VOLUME');
    expect(terminal(events, 'regime', 'PULL-USDT-SWAP')?.reasonCode).toBe('REGIME_OK');
    expect(terminal(events, 'setup', 'FLAT-USDT-SWAP')?.reasonCode).toBe('NO_SETUP');
    expect(terminal(events, 'setup', 'PULL-USDT-SWAP')?.reasonCode).toBe('SETUP_FOUND');
    expect(terminal(events, 'filter', 'PULL-USDT-SWAP')?.reasonCode).toBe('FILTERS_OK');
    expect(terminal(events, 'rank', 'PULL-USDT-SWAP')).toBeDefined();

    // Funnel invariant: what passes a stage is exactly what enters the next one.
    for (let i = 0; i < SCAN_STAGES.length - 1; i++) {
      expect(summary.stageCounts[SCAN_STAGES[i]!].pass, SCAN_STAGES[i]).toBe(summary.stageCounts[SCAN_STAGES[i + 1]!].in);
    }
    // And each pair has at most one terminal event per stage.
    const keys = events.filter((e) => e.instId && (e.outcome === 'pass' || e.outcome === 'reject')).map((e) => `${e.stage}|${e.instId}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('produces a complete candidate for the pullback pair', async () => {
    const { deps } = setup(bullBtc4h());
    const { summary, events } = await runScanCycle(deps);
    const rank = terminal(events, 'rank', 'PULL-USDT-SWAP')!;
    if (rank.outcome === 'pass') {
      const c = summary.candidates.find((x) => x.instId === 'PULL-USDT-SWAP')!;
      expect(c).toMatchObject({ direction: 'long', setup: 'trend_pullback' });
      expect(c.score).toBeGreaterThanOrEqual(strategyConfig.rank.minScore);
      expect(c.facts.length).toBeGreaterThan(2);
      expect(c.stopLoss).toBeLessThan(c.entry);
    } else {
      expect(rank.reasonCode).toBe('SCORE_LOW');
      expect(summary.candidates).toHaveLength(0);
    }
  });

  it('in a chop regime rejects every liquid pair at the regime stage and skips per-pair candle fetches', async () => {
    const { deps, market } = setup(chopBtc4h());
    const { summary, events } = await runScanCycle(deps);

    expect(summary.regime).toBe('chop');
    expect(summary.stageCounts.regime.pass).toBe(0);
    expect(summary.stageCounts.setup.in).toBe(0);
    expect(terminal(events, 'regime', 'PULL-USDT-SWAP')?.reasonCode).toBe('REGIME_CHOP');
    expect(market.candleCalls.every((c) => c.startsWith('BTC-USDT-SWAP'))).toBe(true);
    expect(summary.regimeFacts[0]).toMatch(/no clear trend/);
  });

  it('blocks entries when open positions cannot be read', async () => {
    const { deps } = setup(bullBtc4h(), { getOpenInstIds: async () => { throw new Error('private API down'); } });
    const { events } = await runScanCycle(deps);
    expect(terminal(events, 'filter', 'PULL-USDT-SWAP')?.reasonCode).toBe('TRADING_HALTED');
  });

  it('does not re-enter an instrument that already has a position', async () => {
    const { deps } = setup(bullBtc4h(), { getOpenInstIds: async () => ['PULL-USDT-SWAP'] });
    const { events, summary } = await runScanCycle(deps);
    expect(terminal(events, 'filter', 'PULL-USDT-SWAP')?.reasonCode).toBe('HAS_POSITION');
    expect(summary.candidates).toHaveLength(0);
  });

  it('records stale candles instead of trading on old data', async () => {
    const { deps } = setup(bullBtc4h(), { now: () => NOW + 3 * HOUR });
    const { events } = await runScanCycle(deps);
    expect(terminal(events, 'setup', 'PULL-USDT-SWAP')?.reasonCode).toBe('STALE_CANDLES');
  });

  it('turns a whole-cycle failure into an error event and still returns a summary', async () => {
    const { deps, market } = setup(bullBtc4h());
    market.failInstruments = true;
    const { summary, events } = await runScanCycle(deps);
    expect(events.find((e) => e.outcome === 'error')).toMatchObject({ stage: 'cycle', reasonCode: 'CYCLE_FAILED', reasonText: 'exchange unavailable' });
    expect(summary).toMatchObject({ status: 'failed', candidates: [] });
  });

  it('marks a healthy cycle ok and counts data errors', async () => {
    const { deps } = setup(bullBtc4h());
    expect((await runScanCycle(deps)).summary).toMatchObject({ status: 'ok', dataErrors: 0 });
    const stale = setup(bullBtc4h(), { now: () => NOW + 3 * HOUR });
    expect((await runScanCycle(stale.deps)).summary.dataErrors).toBeGreaterThan(0);
  });

  it('flags a stale 4H candle even when the 1H candle is fresh', async () => {
    const pull1h = longPullbackFixture();
    const { deps } = setup(bullBtc4h(), {}, aggregate4h(pull1h).slice(0, -1));
    const { events } = await runScanCycle(deps);
    expect(terminal(events, 'setup', 'PULL-USDT-SWAP')?.reasonCode).toBe('STALE_CANDLES');
  });

  it('treats a stale BTC 4H series as an unknown regime instead of reusing the previous bar', async () => {
    const { deps } = setup(bullBtc4h().slice(0, 100), { now: () => 299 * H4 * 2 + 10_000 });
    const { summary, events } = await runScanCycle(deps);
    expect(summary.regime).toBe('unknown');
    expect(terminal(events, 'regime', 'PULL-USDT-SWAP')?.reasonCode).toBe('REGIME_UNKNOWN');
  });

  it('keeps the OI baseline for an hour so manual scans do not shift it', async () => {
    const { deps, market } = setup(bullBtc4h());
    await runScanCycle(deps);
    expect(deps.state.openInterestCcy.get('PULL-USDT-SWAP')).toBe(100);

    market.oiCcy = 130;
    await runScanCycle({ ...deps, now: () => NOW + 5 * 60_000 });
    expect(deps.state.openInterestCcy.get('PULL-USDT-SWAP')).toBe(100);

    await runScanCycle({ ...deps, now: () => NOW + 60 * 60_000 });
    expect(deps.state.openInterestCcy.get('PULL-USDT-SWAP')).toBe(130);
  });

  it('records unknown funding explicitly instead of assuming zero', async () => {
    const { deps, market } = setup(bullBtc4h());
    market.failFunding = true;
    const { events } = await runScanCycle(deps);
    expect(events.find((e) => e.stage === 'filter' && e.instId === 'PULL-USDT-SWAP')?.metrics).toMatchObject({ fundingUnknown: true });
  });

  it('normalises funding to a per-8h rate regardless of the settlement interval', () => {
    const base = { instId: 'X', fundingRate: 0.0001, fundingTime: 0 };
    expect(fundingPer8h({ ...base, nextFundingTime: 8 * HOUR })).toBeCloseTo(0.0001);
    expect(fundingPer8h({ ...base, nextFundingTime: HOUR })).toBeCloseTo(0.0008);
    expect(fundingPer8h({ ...base, nextFundingTime: null })).toBeCloseTo(0.0001);
  });
});
