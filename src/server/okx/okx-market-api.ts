import { first, type OkxRestClient } from './okx-rest-client';
import {
  optNum,
  parseAll,
  parseCandleRow,
  parseInstrument,
  parseTicker,
  reqNum,
  type Bar,
  type Candle,
  type FundingRate,
  type Instrument,
  type OpenInterest,
  type Raw,
  type Ticker,
} from './okx-types';

const CANDLES_MAX = 300;
// OKX docs say 100, but 300 is accepted (verified live 2026-12-01); paging by timestamp stays correct either way.
const HISTORY_CANDLES_MAX = 300;

export class OkxMarketApi {
  constructor(private readonly rest: OkxRestClient) {}

  async instruments(instType = 'SWAP'): Promise<Instrument[]> {
    return parseAll(await this.rest.get<Raw>('/api/v5/public/instruments', { instType }), parseInstrument);
  }

  async tickers(instType = 'SWAP'): Promise<Ticker[]> {
    return parseAll(await this.rest.get<Raw>('/api/v5/market/tickers', { instType }), parseTicker);
  }

  /** Latest candles, newest first (includes the unconfirmed current candle). */
  async candles(instId: string, bar: Bar, limit = CANDLES_MAX): Promise<Candle[]> {
    const rows = await this.rest.get<string[]>('/api/v5/market/candles', { instId, bar, limit: Math.min(limit, CANDLES_MAX) });
    return rows.map(parseCandleRow);
  }

  /** Older candles: pass the oldest ts you already have as `before` to page backwards. */
  async historyCandles(instId: string, bar: Bar, before?: number, limit = HISTORY_CANDLES_MAX): Promise<Candle[]> {
    const rows = await this.rest.get<string[]>('/api/v5/market/history-candles', {
      instId,
      bar,
      after: before,
      limit: Math.min(limit, HISTORY_CANDLES_MAX),
    });
    return rows.map(parseCandleRow);
  }

  async fundingRate(instId: string): Promise<FundingRate> {
    const r = first(await this.rest.get<Raw>('/api/v5/public/funding-rate', { instId }), `funding-rate ${instId}`);
    return {
      instId: r.instId,
      fundingRate: reqNum(r.fundingRate, 'fundingRate'),
      fundingTime: reqNum(r.fundingTime, 'fundingTime'),
      nextFundingTime: optNum(r.nextFundingTime),
    };
  }

  /** Realized funding history, newest first. */
  async fundingRateHistory(instId: string, before?: number, limit = 100): Promise<{ fundingTime: number; realizedRate: number | null }[]> {
    const rows = await this.rest.get<Raw>('/api/v5/public/funding-rate-history', { instId, after: before, limit });
    return rows.map((r) => ({ fundingTime: reqNum(r.fundingTime, 'fundingTime'), realizedRate: optNum(r.realizedRate) }));
  }

  async openInterest(instType = 'SWAP'): Promise<OpenInterest[]> {
    const rows = await this.rest.get<Raw>('/api/v5/public/open-interest', { instType });
    return parseAll(rows, (r) => ({ instId: r.instId, oi: reqNum(r.oi, 'oi'), oiCcy: reqNum(r.oiCcy, 'oiCcy'), oiUsd: reqNum(r.oiUsd, 'oiUsd') }));
  }
}
