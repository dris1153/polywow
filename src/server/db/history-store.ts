import type { DatabaseSync } from 'node:sqlite';
import type { Candle } from '../okx/okx-types';

type Row = Record<string, number>;

/** Cache of OKX history for the backtester. Candles are 1H only; 4H is aggregated so both timeframes always agree. */
export class HistoryStore {
  constructor(private readonly db: DatabaseSync) {}

  saveCandles(instId: string, candles: Candle[]): void {
    const insert = this.db.prepare(
      'INSERT OR REPLACE INTO history_candles (inst_id, bar, ts, open, high, low, close, vol_contracts, vol_base, vol_quote) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    this.db.exec('BEGIN');
    try {
      for (const c of candles) {
        if (!c.confirmed) continue;
        insert.run(instId, '1H', c.ts, c.open, c.high, c.low, c.close, c.volContracts, c.volBase, c.volQuote);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Funding settlements of a reference venue (Binance), keyed by the matching OKX instrument; research only. */
  saveRefFunding(instId: string, rows: { fundingTime: number; rate: number }[]): void {
    const insert = this.db.prepare('INSERT OR REPLACE INTO ref_funding (inst_id, ts, rate) VALUES (?, ?, ?)');
    this.db.exec('BEGIN');
    try {
      for (const r of rows) insert.run(instId, r.fundingTime, r.rate);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  refFunding(instId: string): { ts: number; rate: number }[] {
    return this.db.prepare('SELECT ts, rate FROM ref_funding WHERE inst_id = ? ORDER BY ts').all(instId) as { ts: number; rate: number }[];
  }

  refFundingLast(instId: string): number | null {
    return (this.db.prepare('SELECT MAX(ts) AS m FROM ref_funding WHERE inst_id = ?').get(instId) as { m: number | null }).m;
  }

  range(instId: string): { min: number; max: number } | null {
    const r = this.db.prepare("SELECT MIN(ts) AS min, MAX(ts) AS max FROM history_candles WHERE inst_id = ? AND bar = '1H'").get(instId) as { min: number | null; max: number | null };
    return r.min === null || r.max === null ? null : { min: r.min, max: r.max };
  }

  /** Ascending 1H candles in [from, to]. */
  candles(instId: string, from = 0, to = Number.MAX_SAFE_INTEGER): Candle[] {
    const rows = this.db
      .prepare("SELECT * FROM history_candles WHERE inst_id = ? AND bar = '1H' AND ts BETWEEN ? AND ? ORDER BY ts")
      .all(instId, from, to) as Row[];
    return rows.map((r) => ({
      ts: r.ts!,
      open: r.open!,
      high: r.high!,
      low: r.low!,
      close: r.close!,
      volContracts: r.vol_contracts!,
      volBase: r.vol_base!,
      volQuote: r.vol_quote!,
      confirmed: true,
    }));
  }

  /** Number of places where consecutive 1H candles are not exactly one hour apart. */
  gapCount(instId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM (
           SELECT ts - LAG(ts) OVER (ORDER BY ts) AS d FROM history_candles WHERE inst_id = ? AND bar = '1H'
         ) WHERE d IS NOT NULL AND d != 3600000`,
      )
      .get(instId) as { n: number };
    return Number(row.n);
  }

  instruments(): string[] {
    return (this.db.prepare("SELECT DISTINCT inst_id FROM history_candles WHERE bar = '1H' ORDER BY inst_id").all() as { inst_id: string }[]).map((r) => r.inst_id);
  }

  saveFunding(instId: string, rows: { fundingTime: number; realizedRate: number | null }[]): void {
    const insert = this.db.prepare('INSERT OR REPLACE INTO history_funding (inst_id, ts, rate) VALUES (?, ?, ?)');
    this.db.exec('BEGIN');
    try {
      for (const r of rows) if (r.realizedRate !== null) insert.run(instId, r.fundingTime, r.realizedRate);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Map of settlement time -> realized rate. */
  funding(instId: string): Map<number, number> {
    const rows = this.db.prepare('SELECT ts, rate FROM history_funding WHERE inst_id = ?').all(instId) as Row[];
    return new Map(rows.map((r) => [r.ts!, r.rate!]));
  }
}
