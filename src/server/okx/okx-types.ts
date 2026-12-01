// OKX returns every number as a string; parse once at the edge.
export type Raw = Record<string, any>;

/** Number('') is 0, which would read as a real price; empty/missing means "no value". */
export function optNum(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** For fields that must be present: fail loudly instead of propagating NaN or a fake 0. */
export function reqNum(v: unknown, field: string): number {
  const n = optNum(v);
  if (n === null) throw new Error(`OKX field "${field}" is empty or not numeric: ${JSON.stringify(v)}`);
  return n;
}

/** Skips rows the parser rejects (e.g. pre-market instruments with empty contract fields). */
export function parseAll<T>(rows: Raw[], parser: (r: Raw) => T): T[] {
  return rows.flatMap((r) => {
    try {
      return [parser(r)];
    } catch {
      return [];
    }
  });
}

export type Bar = '1m' | '5m' | '15m' | '30m' | '1H' | '2H' | '4H' | '1D';

export interface Candle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volContracts: number;
  volBase: number;
  volQuote: number;
  confirmed: boolean;
}

/** Row: [ts, o, h, l, c, vol(contracts), volCcy(base), volCcyQuote, confirm]; newest first in REST responses. */
export function parseCandleRow(r: string[]): Candle {
  return {
    ts: reqNum(r[0], 'candle.ts'),
    open: reqNum(r[1], 'candle.open'),
    high: reqNum(r[2], 'candle.high'),
    low: reqNum(r[3], 'candle.low'),
    close: reqNum(r[4], 'candle.close'),
    volContracts: reqNum(r[5], 'candle.vol'),
    volBase: reqNum(r[6], 'candle.volCcy'),
    volQuote: reqNum(r[7], 'candle.volCcyQuote'),
    confirmed: r[8] === '1',
  };
}

export interface Instrument {
  instId: string;
  ctVal: number;
  ctValCcy: string;
  ctType: string;
  /** OKX instCategory: '1' crypto, '3' stock tokens, '4' commodities. The BTC regime only makes sense for crypto. */
  instCategory: string;
  lotSz: number;
  minSz: number;
  /** Largest single market order in contracts; null when OKX does not state one. */
  maxMktSz: number | null;
  tickSz: number;
  settleCcy: string;
  state: string;
  listTime: number;
  maxLever: number;
}

export function parseInstrument(r: Raw): Instrument {
  return {
    instId: r.instId,
    ctVal: reqNum(r.ctVal, 'ctVal'),
    ctValCcy: r.ctValCcy,
    ctType: r.ctType,
    instCategory: String(r.instCategory ?? ''),
    lotSz: reqNum(r.lotSz, 'lotSz'),
    minSz: reqNum(r.minSz, 'minSz'),
    maxMktSz: optNum(r.maxMktSz),
    tickSz: reqNum(r.tickSz, 'tickSz'),
    settleCcy: r.settleCcy,
    state: r.state,
    listTime: optNum(r.listTime) ?? 0,
    maxLever: optNum(r.lever) ?? 1,
  };
}

export interface Ticker {
  instId: string;
  last: number;
  /** Null when the book side is empty. */
  bidPx: number | null;
  askPx: number | null;
  /** 24h volume in contracts; quote volume = volContracts24h * ctVal * last for linear swaps. */
  volContracts24h: number;
  ts: number;
}

export function parseTicker(r: Raw): Ticker {
  return {
    instId: r.instId,
    last: reqNum(r.last, 'last'),
    bidPx: optNum(r.bidPx),
    askPx: optNum(r.askPx),
    volContracts24h: reqNum(r.vol24h, 'vol24h'),
    ts: reqNum(r.ts, 'ts'),
  };
}

export interface FundingRate {
  instId: string;
  fundingRate: number;
  fundingTime: number;
  nextFundingTime: number | null;
}

export interface OpenInterest {
  instId: string;
  oi: number;
  oiCcy: number;
  oiUsd: number;
}

export interface Position {
  instId: string;
  mgnMode: string;
  posSide: string;
  /** Net mode: positive = long, negative = short, in contracts. */
  pos: number;
  /** Null when the exchange returns an empty string (e.g. no position, no liquidation price). */
  avgPx: number | null;
  markPx: number | null;
  upl: number | null;
  lever: number | null;
  liqPx: number | null;
  margin: number | null;
  /** Accumulated funding for this position since it was opened (signed USDT). */
  fundingFee: number | null;
  posId: string;
  cTime: number;
  uTime: number;
  closeOrderAlgo: Raw[];
}

export function parsePosition(r: Raw): Position {
  return {
    instId: r.instId,
    mgnMode: r.mgnMode,
    posSide: r.posSide,
    pos: reqNum(r.pos, 'pos'),
    avgPx: optNum(r.avgPx),
    markPx: optNum(r.markPx),
    upl: optNum(r.upl),
    lever: optNum(r.lever),
    liqPx: optNum(r.liqPx),
    margin: optNum(r.margin),
    fundingFee: optNum(r.fundingFee),
    posId: r.posId,
    cTime: reqNum(r.cTime, 'cTime'),
    uTime: reqNum(r.uTime, 'uTime'),
    closeOrderAlgo: r.closeOrderAlgo ?? [],
  };
}

/** Fields are null when OKX returns '' (e.g. availEq outside cross/portfolio margin). */
export interface BalanceDetail {
  ccy: string;
  eq: number | null;
  availBal: number | null;
  availEq: number | null;
  upl: number | null;
}

export interface AccountBalance {
  totalEq: number;
  details: BalanceDetail[];
}

export interface AccountConfig {
  acctLv: string;
  posMode: 'net_mode' | 'long_short_mode';
  uid: string;
}

export interface OrderAck {
  clOrdId: string;
  ordId: string;
  sCode: string;
  sMsg: string;
}
