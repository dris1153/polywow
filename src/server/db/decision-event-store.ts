import type { DatabaseSync } from 'node:sqlite';
import type { CycleSummary, DecisionEvent } from '../../shared/decision-types';

export interface EventQuery {
  env: 'demo' | 'live';
  cycleId?: string;
  instId?: string;
  stage?: string;
  outcome?: string;
  /** Paging cursor: events strictly older than (before, beforeId) in (ts, id) order. */
  before?: number;
  beforeId?: string;
  limit?: number;
}

const MAX_LIMIT = 5000;
const DAY_MS = 86_400_000;
export const EVENT_RETENTION_DAYS = 30;

type Row = Record<string, string | number | null>;

function toEvent(r: Row): DecisionEvent {
  return {
    id: r.id as string,
    cycleId: r.cycle_id as string,
    env: r.env as 'demo' | 'live',
    ts: r.ts as number,
    stage: r.stage as DecisionEvent['stage'],
    instId: r.inst_id as string | null,
    outcome: r.outcome as DecisionEvent['outcome'],
    reasonCode: r.reason_code as DecisionEvent['reasonCode'],
    reasonText: r.reason_text as string,
    metrics: JSON.parse(r.metrics_json as string),
  };
}

export class DecisionEventStore {
  constructor(private readonly db: DatabaseSync) {}

  saveCycle(summary: CycleSummary, events: DecisionEvent[]): void {
    const insertCycle = this.db.prepare(
      'INSERT INTO scan_cycles (cycle_id, env, started_at, finished_at, regime, summary_json) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const insertEvent = this.db.prepare(
      'INSERT INTO decision_events (id, cycle_id, env, ts, stage, inst_id, outcome, reason_code, reason_text, metrics_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    this.db.exec('BEGIN');
    try {
      insertCycle.run(summary.cycleId, summary.env, summary.startedAt, summary.finishedAt, summary.regime, JSON.stringify(summary));
      for (const e of events) {
        insertEvent.run(e.id, e.cycleId, e.env, e.ts, e.stage, e.instId, e.outcome, e.reasonCode, e.reasonText, JSON.stringify(e.metrics));
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Events that belong to no scan cycle (risk, execution and position management). */
  appendEvents(events: DecisionEvent[]): void {
    const insert = this.db.prepare('INSERT OR IGNORE INTO decision_events (id, cycle_id, env, ts, stage, inst_id, outcome, reason_code, reason_text, metrics_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const e of events) insert.run(e.id, e.cycleId, e.env, e.ts, e.stage, e.instId, e.outcome, e.reasonCode, e.reasonText, JSON.stringify(e.metrics));
  }

  listCycles(env: 'demo' | 'live', limit = 20): CycleSummary[] {
    const rows = this.db.prepare('SELECT summary_json FROM scan_cycles WHERE env = ? ORDER BY started_at DESC LIMIT ?').all(env, clamp(limit)) as Row[];
    return rows.map((r) => JSON.parse(r.summary_json as string));
  }

  getCycle(cycleId: string): CycleSummary | null {
    const row = this.db.prepare('SELECT summary_json FROM scan_cycles WHERE cycle_id = ?').get(cycleId) as Row | undefined;
    return row ? JSON.parse(row.summary_json as string) : null;
  }

  queryEvents(q: EventQuery): DecisionEvent[] {
    const where = ['env = ?'];
    const args: (string | number)[] = [q.env];
    const add = (clause: string, value: string | number | undefined) => {
      if (value === undefined) return;
      where.push(clause);
      args.push(value);
    };
    add('cycle_id = ?', q.cycleId);
    add('inst_id = ?', q.instId);
    add('stage = ?', q.stage);
    add('outcome = ?', q.outcome);
    if (q.before !== undefined) {
      if (q.beforeId !== undefined) {
        where.push('(ts < ? OR (ts = ? AND id < ?))');
        args.push(q.before, q.before, q.beforeId);
      } else {
        where.push('ts < ?');
        args.push(q.before);
      }
    }
    const sql = `SELECT * FROM decision_events WHERE ${where.join(' AND ')} ORDER BY ts DESC, id DESC LIMIT ?`;
    return (this.db.prepare(sql).all(...args, clamp(q.limit ?? 200)) as Row[]).map(toEvent);
  }

  prune(now = Date.now()): number {
    const cutoff = now - EVENT_RETENTION_DAYS * DAY_MS;
    this.db.prepare('DELETE FROM scan_cycles WHERE started_at < ?').run(cutoff);
    return Number(this.db.prepare('DELETE FROM decision_events WHERE ts < ?').run(cutoff).changes);
  }
}

const clamp = (limit: number) => Math.min(Math.max(1, Math.floor(limit) || 1), MAX_LIMIT);
