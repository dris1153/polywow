import { priceAt, type Book, type XsConfig } from '../backtest/xs-momentum';
import type { Instrument, Position } from '../okx/okx-types';

export type Spec = Pick<Instrument, 'ctVal' | 'lotSz' | 'minSz' | 'maxMktSz'>;

/** Demo prices of thin instruments can be unrelated to the real market; such legs would not test the strategy. */
const MAX_PRICE_GAP = 0.1;

export interface PlannedOrder {
  clOrdId: string;
  instId: string;
  kind: 'open' | 'close' | 'skip';
  side: 'buy' | 'sell';
  sz: number;
  refPx: number;
  /** Price on the trading venue when the plan was made; the benchmark for slippage (refPx is the real market). */
  venuePx?: number;
  ctVal: number;
  note?: string;
}

const decimals = (x: number): number => {
  const s = String(x);
  return s.includes('e-') ? Number(s.split('e-')[1]) : (s.split('.')[1]?.length ?? 0);
};

/** Contracts worth `notionalUsd` rounded down to the lot size; null when below the minimum order size. */
export function contractsFor(notionalUsd: number, refPx: number, spec: Pick<Spec, 'ctVal' | 'lotSz' | 'minSz'>): number | null {
  const lots = Math.floor(notionalUsd / (refPx * spec.ctVal) / spec.lotSz + 1e-9);
  const sz = Number((lots * spec.lotSz).toFixed(decimals(spec.lotSz)));
  return sz >= spec.minSz && sz > 0 ? sz : null;
}

export const formatSz = (sz: number, spec: Spec): string => sz.toFixed(decimals(spec.lotSz));

export interface PlanInput {
  boundaryTs: number;
  book: Book;
  /** Instruments this test has traded or held; only these are ever closed, and any other position is foreign. */
  managed: Set<string>;
  positions: Position[];
  specs: Map<string, Spec>;
  /** USDT collateral of the account. */
  equity: number;
  /** Last prices on the trading venue (demo), to catch instruments whose price differs from the real market. */
  venuePrices: Map<string, number>;
  cfg: XsConfig;
  /** Alphanumeric prefix of every clOrdId; a rehearsal uses its own so it never collides with real orders. */
  idPrefix?: string;
}

/**
 * Orders that move the held book to the target: close dropped or flipped legs, open new ones, leave unchanged legs alone
 * (the backtest charges costs only on changes). Positions outside the previous book are never touched.
 */
export function planOrders(input: PlanInput): PlannedOrder[] {
  const { book, managed, positions, specs, equity, venuePrices, cfg, boundaryTs, idPrefix = 'xs' } = input;
  const day = new Date(boundaryTs).toISOString().slice(2, 10).replace(/-/g, '');
  const orders: PlannedOrder[] = [];
  const add = (o: Omit<PlannedOrder, 'clOrdId'>) => orders.push({ ...o, clOrdId: `${idPrefix}${day}${o.kind[0]}${String(orders.length).padStart(2, '0')}` });
  const held = new Map(positions.filter((p) => p.pos !== 0).map((p) => [p.instId, p]));
  const target = new Map<string, 'long' | 'short'>([...book.longs.map((r) => [r.id, 'long'] as const), ...book.shorts.map((r) => [r.id, 'short'] as const)]);
  const sideOf = (p: Position) => (p.pos > 0 ? 'long' : 'short');

  for (const instId of [...managed].sort()) {
    const pos = held.get(instId);
    if (!pos || target.get(instId) === sideOf(pos)) continue;
    const spec = specs.get(instId);
    add({ instId, kind: 'close', side: pos.pos > 0 ? 'sell' : 'buy', sz: Math.abs(pos.pos), refPx: pos.markPx ?? pos.avgPx ?? 0, venuePx: venuePrices.get(instId), ctVal: spec?.ctVal ?? 1 });
    held.delete(instId);
  }

  const k = book.longs.length;
  const notional = k > 0 ? (equity * cfg.sidePct) / k : 0;
  const open = (r: Book['longs'][number], side: 'long' | 'short') => {
    const spec = specs.get(r.id);
    const refPx = priceAt(r.p, boundaryTs) ?? 0;
    const base = { instId: r.id, side: side === 'long' ? ('buy' as const) : ('sell' as const), refPx, venuePx: venuePrices.get(r.id), ctVal: spec?.ctVal ?? 1 };
    const pos = held.get(r.id);
    if (pos && managed.has(r.id) && sideOf(pos) === side) return; // already held by this test
    if (pos) return add({ ...base, kind: 'skip', sz: 0, note: 'foreign position on this instrument' });
    const venuePx = venuePrices.get(r.id);
    if (venuePx === undefined || Math.abs(venuePx / refPx - 1) > MAX_PRICE_GAP) return add({ ...base, kind: 'skip', sz: 0, note: `venue price ${venuePx ?? 'missing'} differs from real market ${refPx}` });
    const sz = spec ? contractsFor(notional, refPx, spec) : null;
    if (sz === null) return add({ ...base, kind: 'skip', sz: 0, note: 'below minimum order size or no instrument spec' });
    if (spec?.maxMktSz != null && sz > spec.maxMktSz) return add({ ...base, kind: 'skip', sz: 0, note: `size ${sz} exceeds the max market order ${spec.maxMktSz}` });
    add({ ...base, kind: 'open', sz });
  };
  book.longs.forEach((r) => open(r, 'long'));
  book.shorts.forEach((r) => open(r, 'short'));
  return orders;
}
