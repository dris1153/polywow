import type { DatabaseSync } from 'node:sqlite';
import type { Direction } from '../../shared/decision-types';

export type TradeStatus = 'pending' | 'open' | 'closed' | 'expired' | 'failed';

export interface Trade {
  id: number;
  env: 'demo' | 'live';
  instId: string;
  direction: Direction;
  cycleId: string;
  candleTs: number;
  clOrdId: string;
  status: TradeStatus;
  contracts: number;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  ctVal: number;
  sizeMult: number;
  /** USDT lost if the stop is hit, before costs. */
  riskUsd: number;
  ordId: string | null;
  /** The entry order is cancelled if it has not filled by then. */
  expiresAt: number;
  createdAt: number;
  filledAt: number | null;
  fillPx: number | null;
  fillSz: number | null;
  beMoved: boolean;
  closedAt: number | null;
  closePx: number | null;
  closeReason: string | null;
  pnlUsd: number | null;
  note: string | null;
}

export type NewTrade = Pick<Trade, 'env' | 'instId' | 'direction' | 'cycleId' | 'candleTs' | 'clOrdId' | 'contracts' | 'entry' | 'stopLoss' | 'takeProfit' | 'ctVal' | 'sizeMult' | 'riskUsd' | 'expiresAt' | 'createdAt'>;

export type TradePatch = Partial<Pick<Trade, 'status' | 'ordId' | 'filledAt' | 'fillPx' | 'fillSz' | 'beMoved' | 'closedAt' | 'closePx' | 'closeReason' | 'pnlUsd' | 'note'>>;

type Row = Record<string, string | number | null>;

const COLUMNS: Record<keyof TradePatch, string> = {
  status: 'status', ordId: 'ord_id', filledAt: 'filled_at', fillPx: 'fill_px', fillSz: 'fill_sz', beMoved: 'be_moved', closedAt: 'closed_at', closePx: 'close_px', closeReason: 'close_reason', pnlUsd: 'pnl_usd', note: 'note',
};

const toTrade = (r: Row): Trade => ({
  id: r.id as number, env: r.env as Trade['env'], instId: r.inst_id as string, direction: r.direction as Direction, cycleId: r.cycle_id as string, candleTs: r.candle_ts as number,
  clOrdId: r.cl_ord_id as string, status: r.status as TradeStatus, contracts: r.contracts as number, entry: r.entry as number, stopLoss: r.stop_loss as number, takeProfit: r.take_profit as number,
  ctVal: r.ct_val as number, sizeMult: r.size_mult as number, riskUsd: r.risk_usd as number, ordId: r.ord_id as string | null, expiresAt: r.expires_at as number, createdAt: r.created_at as number,
  filledAt: r.filled_at as number | null, fillPx: r.fill_px as number | null, fillSz: r.fill_sz as number | null, beMoved: r.be_moved === 1, closedAt: r.closed_at as number | null,
  closePx: r.close_px as number | null, closeReason: r.close_reason as string | null, pnlUsd: r.pnl_usd as number | null, note: r.note as string | null,
});

export class TradeStore {
  constructor(private readonly db: DatabaseSync) {}

  /** Throws on a duplicate (env, clOrdId): the same signal can never be entered twice. */
  insert(t: NewTrade): Trade {
    const res = this.db
      .prepare(
        `INSERT INTO trades (env, inst_id, direction, cycle_id, candle_ts, cl_ord_id, status, contracts, entry, stop_loss, take_profit, ct_val, size_mult, risk_usd, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(t.env, t.instId, t.direction, t.cycleId, t.candleTs, t.clOrdId, t.contracts, t.entry, t.stopLoss, t.takeProfit, t.ctVal, t.sizeMult, t.riskUsd, t.expiresAt, t.createdAt);
    return this.get(Number(res.lastInsertRowid))!;
  }

  get(id: number): Trade | null {
    const row = this.db.prepare('SELECT * FROM trades WHERE id = ?').get(id) as Row | undefined;
    return row ? toTrade(row) : null;
  }

  byClOrdId(env: string, clOrdId: string): Trade | null {
    const row = this.db.prepare('SELECT * FROM trades WHERE env = ? AND cl_ord_id = ?').get(env, clOrdId) as Row | undefined;
    return row ? toTrade(row) : null;
  }

  /** Trades that still hold an order or a position. */
  active(env: string): Trade[] {
    return (this.db.prepare("SELECT * FROM trades WHERE env = ? AND status IN ('pending','open') ORDER BY id").all(env) as Row[]).map(toTrade);
  }

  /** Recently closed trades whose realized PnL was not yet in positions-history when they were closed. */
  closedWithoutPnl(env: string, since: number): Trade[] {
    return (this.db.prepare("SELECT * FROM trades WHERE env = ? AND status = 'closed' AND pnl_usd IS NULL AND closed_at >= ? ORDER BY id").all(env, since) as Row[]).map(toTrade);
  }

  recent(env: string, limit: number): Trade[] {
    return (this.db.prepare('SELECT * FROM trades WHERE env = ? ORDER BY id DESC LIMIT ?').all(env, limit) as Row[]).map(toTrade);
  }

  update(id: number, patch: TradePatch): void {
    const entries = Object.entries(patch) as [keyof TradePatch, unknown][];
    if (entries.length === 0) return;
    const sets = entries.map(([k]) => `${COLUMNS[k]} = ?`).join(', ');
    this.db.prepare(`UPDATE trades SET ${sets} WHERE id = ?`).run(...entries.map(([k, v]) => (k === 'beMoved' ? (v ? 1 : 0) : (v as string | number | null))), id);
  }

  saveEquity(env: string, ts: number, equity: number): void {
    this.db.prepare('INSERT OR REPLACE INTO equity_snapshots (env, ts, equity) VALUES (?, ?, ?)').run(env, ts, equity);
  }

  equitySeries(env: string, since: number): { ts: number; equity: number }[] {
    return this.db.prepare('SELECT ts, equity FROM equity_snapshots WHERE env = ? AND ts >= ? ORDER BY ts').all(env, since) as { ts: number; equity: number }[];
  }

  peakEquity(env: string, since: number): number | null {
    return (this.db.prepare('SELECT MAX(equity) AS m FROM equity_snapshots WHERE env = ? AND ts >= ?').get(env, since) as { m: number | null }).m;
  }

  /** First snapshot at or after `since`: the day-start equity for the daily loss limit. */
  firstEquityAfter(env: string, since: number): number | null {
    const r = this.db.prepare('SELECT equity FROM equity_snapshots WHERE env = ? AND ts >= ? ORDER BY ts LIMIT 1').get(env, since) as { equity: number } | undefined;
    return r?.equity ?? null;
  }

  getState(env: string, key: string): string | null {
    const r = this.db.prepare('SELECT value FROM engine_state WHERE env = ? AND key = ?').get(env, key) as { value: string } | undefined;
    return r?.value ?? null;
  }

  setState(env: string, key: string, value: string): void {
    this.db.prepare('INSERT OR REPLACE INTO engine_state (env, key, value) VALUES (?, ?, ?)').run(env, key, value);
  }
}
