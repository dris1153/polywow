import type { DatabaseSync } from 'node:sqlite';
import type { OkxEnv } from '../config';
import type { PlannedOrder } from '../xs/xs-plan';

export type RebalanceStatus = 'planned' | 'executed' | 'failed' | 'missed';
export type FillStatus = 'planned' | 'sent' | 'filled' | 'failed' | 'skipped';

export interface StoredBook {
  eligible: number;
  longs: string[];
  shorts: string[];
}

export interface RebalanceRow {
  id: number;
  env: OkxEnv;
  boundaryTs: number;
  status: RebalanceStatus;
  equity: number | null;
  book: StoredBook | null;
  note: string | null;
}

export interface LegRow {
  instId: string;
  pos: number;
  markPx: number | null;
  fundingFee: number | null;
  ctVal: number;
}

export interface FillRow {
  clOrdId: string;
  instId: string;
  kind: PlannedOrder['kind'];
  side: 'buy' | 'sell';
  sz: number;
  refPx: number;
  venuePx: number | null;
  ctVal: number;
  status: FillStatus;
  fillPx: number | null;
  fillSz: number | null;
  fee: number | null;
  note: string | null;
}

type Raw = Record<string, any>;

const toRebalance = (r: Raw): RebalanceRow => ({
  id: r.id,
  env: r.env,
  boundaryTs: r.boundary_ts,
  status: r.status,
  equity: r.equity,
  book: r.book_json ? (JSON.parse(r.book_json) as StoredBook) : null,
  note: r.note,
});

/** Forward-test ledger: one row per weekly rebalance, the legs held before trading, and every order with its fill. */
export class XsStore {
  constructor(private readonly db: DatabaseSync) {}

  rebalance(env: OkxEnv, boundaryTs: number): RebalanceRow | null {
    const r = this.db.prepare('SELECT * FROM xs_rebalances WHERE env = ? AND boundary_ts = ?').get(env, boundaryTs) as Raw | undefined;
    return r ? toRebalance(r) : null;
  }

  rebalances(env: OkxEnv): RebalanceRow[] {
    return (this.db.prepare('SELECT * FROM xs_rebalances WHERE env = ? ORDER BY boundary_ts').all(env) as Raw[]).map(toRebalance);
  }

  /** Rebalances still waiting for fills or reconciliation, oldest first. */
  openRebalances(env: OkxEnv): RebalanceRow[] {
    return (this.db.prepare("SELECT * FROM xs_rebalances WHERE env = ? AND status = 'planned' ORDER BY boundary_ts").all(env) as Raw[]).map(toRebalance);
  }

  create(env: OkxEnv, boundaryTs: number, status: RebalanceStatus, equity: number | null, book: StoredBook | null, note: string | null, now: number): number {
    const r = this.db
      .prepare('INSERT INTO xs_rebalances (env, boundary_ts, status, equity, book_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(env, boundaryTs, status, equity, book ? JSON.stringify(book) : null, note, now);
    return Number(r.lastInsertRowid);
  }

  setStatus(id: number, status: RebalanceStatus, note?: string): void {
    this.db.prepare('UPDATE xs_rebalances SET status = ?, note = COALESCE(?, note) WHERE id = ?').run(status, note ?? null, id);
  }

  /** Persists the plan atomically so a crash can never leave a rebalance without its orders. */
  savePlan(env: OkxEnv, boundaryTs: number, equity: number, book: StoredBook, legs: LegRow[], orders: PlannedOrder[], now: number): number {
    this.db.exec('BEGIN');
    try {
      const id = this.create(env, boundaryTs, 'planned', equity, book, null, now);
      this.saveLegs(id, legs);
      this.planFills(id, orders);
      this.db.exec('COMMIT');
      return id;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Every instrument this test has ever traded or held: these, and only these, may be closed, so no failed week can orphan a position. */
  managedInstruments(env: OkxEnv): Set<string> {
    const rows = this.db
      .prepare(
        `SELECT f.inst_id AS inst_id FROM xs_fills f JOIN xs_rebalances r ON r.id = f.rebalance_id WHERE r.env = ? AND f.status != 'skipped'
         UNION SELECT l.inst_id FROM xs_legs l JOIN xs_rebalances r ON r.id = l.rebalance_id WHERE r.env = ?`,
      )
      .all(env, env) as Raw[];
    return new Set(rows.map((r) => r.inst_id as string));
  }

  saveLegs(id: number, legs: LegRow[]): void {
    const insert = this.db.prepare('INSERT OR REPLACE INTO xs_legs (rebalance_id, inst_id, pos, mark_px, funding_fee, ct_val) VALUES (?, ?, ?, ?, ?, ?)');
    for (const l of legs) insert.run(id, l.instId, l.pos, l.markPx, l.fundingFee, l.ctVal);
  }

  legs(id: number): LegRow[] {
    return (this.db.prepare('SELECT * FROM xs_legs WHERE rebalance_id = ?').all(id) as Raw[]).map((r) => ({ instId: r.inst_id, pos: r.pos, markPx: r.mark_px, fundingFee: r.funding_fee, ctVal: r.ct_val }));
  }

  planFills(id: number, orders: PlannedOrder[]): void {
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO xs_fills (rebalance_id, clord_id, inst_id, kind, side, sz, ref_px, venue_px, ct_val, status, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const o of orders) insert.run(id, o.clOrdId, o.instId, o.kind, o.side, o.sz, o.refPx, o.venuePx ?? null, o.ctVal, o.kind === 'skip' ? 'skipped' : 'planned', o.note ?? null);
  }

  fills(id: number): FillRow[] {
    const rows = this.db.prepare('SELECT * FROM xs_fills WHERE rebalance_id = ? ORDER BY clord_id').all(id) as Raw[];
    return rows.map((r) => ({
      clOrdId: r.clord_id,
      instId: r.inst_id,
      kind: r.kind,
      side: r.side,
      sz: r.sz,
      refPx: r.ref_px,
      venuePx: r.venue_px,
      ctVal: r.ct_val,
      status: r.status,
      fillPx: r.fill_px,
      fillSz: r.fill_sz,
      fee: r.fee,
      note: r.note,
    }));
  }

  updateFill(id: number, clOrdId: string, patch: { status: FillStatus; fillPx?: number | null; fillSz?: number | null; fee?: number | null; note?: string | null }): void {
    this.db
      .prepare("UPDATE xs_fills SET status = ?, fill_px = COALESCE(?, fill_px), fill_sz = COALESCE(?, fill_sz), fee = COALESCE(?, fee), note = COALESCE(?, note) WHERE rebalance_id = ? AND clord_id = ? AND status != 'filled'")
      .run(patch.status, patch.fillPx ?? null, patch.fillSz ?? null, patch.fee ?? null, patch.note ?? null, id, clOrdId);
  }
}
