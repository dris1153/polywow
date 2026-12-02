import { check } from '../../shared/decision-types';
import type { CycleRecorder } from '../engine/cycle-recorder';
import type { Instrument, Ticker } from '../okx/okx-types';
import type { StrategyConfig } from '../strategy/strategy-config';

export interface LiquidInstrument {
  instrument: Instrument;
  ticker: Ticker;
  quoteVolUsd24h: number;
}

const DAY_MS = 86_400_000;
const fmtUsd = (v: number) => `$${(v / 1e6).toFixed(1)}M`;

/** Universe stage (USDT linear swaps that are live and seasoned) then liquidity stage; records an event per instrument. */
export function buildLiquidUniverse(
  instruments: Instrument[],
  tickers: Ticker[],
  cfg: StrategyConfig,
  now: number,
  rec: CycleRecorder,
): LiquidInstrument[] {
  const tickerById = new Map(tickers.map((t) => [t.instId, t]));
  const universe: { instrument: Instrument; ticker: Ticker }[] = [];

  for (const instrument of instruments) {
    // Outside the universe by definition (no event): inverse contracts, and stock/commodity perps whose price has nothing to do with the BTC regime.
    if (instrument.settleCcy !== 'USDT' || instrument.ctType !== 'linear' || instrument.instCategory !== '1') continue;
    const { instId } = instrument;
    const ticker = tickerById.get(instId);
    const ageDays = instrument.listTime > 0 ? (now - instrument.listTime) / DAY_MS : Infinity;
    if (instrument.state !== 'live') rec.reject('universe', instId, 'NOT_LIVE', `State is ${instrument.state}`);
    else if (ageDays < cfg.universe.minListedDays) rec.reject('universe', instId, 'NEW_LISTING', `Listed ${ageDays.toFixed(0)} days ago (min ${cfg.universe.minListedDays})`, { ageDays: Math.round(ageDays), ...check(Math.round(ageDays), cfg.universe.minListedDays, 'min', 'days') });
    else if (!ticker) rec.reject('universe', instId, 'NO_TICKER', 'No ticker returned');
    else {
      rec.pass('universe', instId, 'UNIVERSE_OK', 'Live USDT swap');
      universe.push({ instrument, ticker });
    }
  }

  const passing: LiquidInstrument[] = [];
  for (const { instrument, ticker } of universe) {
    const { instId } = instrument;
    const quoteVolUsd24h = ticker.volContracts24h * instrument.ctVal * ticker.last;
    const spreadPct = ticker.bidPx && ticker.askPx ? ((ticker.askPx - ticker.bidPx) / ((ticker.askPx + ticker.bidPx) / 2)) * 100 : null;
    const metrics = { quoteVolUsd24h: Math.round(quoteVolUsd24h), spreadPct: spreadPct === null ? null : Number(spreadPct.toFixed(4)) };

    if (quoteVolUsd24h < cfg.liquidity.minQuoteVolUsd24h) {
      rec.reject('liquidity', instId, 'LOW_VOLUME', `24h volume ${fmtUsd(quoteVolUsd24h)} is below ${fmtUsd(cfg.liquidity.minQuoteVolUsd24h)}`, { ...metrics, ...check(Math.round(quoteVolUsd24h), cfg.liquidity.minQuoteVolUsd24h, 'min', 'usd') });
    } else if (spreadPct === null || spreadPct > cfg.liquidity.maxSpreadPct) {
      rec.reject('liquidity', instId, 'WIDE_SPREAD', spreadPct === null ? 'Order book side is empty' : `Spread ${spreadPct.toFixed(3)}% is above ${cfg.liquidity.maxSpreadPct}%`, spreadPct === null ? metrics : { ...metrics, ...check(Number(spreadPct.toFixed(4)), cfg.liquidity.maxSpreadPct, 'max', 'pct') });
    } else {
      passing.push({ instrument, ticker, quoteVolUsd24h });
    }
  }

  passing.sort((a, b) => b.quoteVolUsd24h - a.quoteVolUsd24h);
  passing.forEach((p, idx) => {
    const metrics = { quoteVolUsd24h: Math.round(p.quoteVolUsd24h), volumeRank: idx + 1 };
    if (idx < cfg.liquidity.topN) rec.pass('liquidity', p.instrument.instId, 'LIQUID', `Volume rank #${idx + 1}`, { ...metrics, ...check(Math.round(p.quoteVolUsd24h), cfg.liquidity.minQuoteVolUsd24h, 'min', 'usd') });
    else rec.reject('liquidity', p.instrument.instId, 'NOT_TOP_VOLUME', `Volume rank #${idx + 1} is outside the top ${cfg.liquidity.topN}`, { ...metrics, ...check(idx + 1, cfg.liquidity.topN, 'max', 'rank') });
  });
  return passing.slice(0, cfg.liquidity.topN);
}
