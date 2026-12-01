import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Append-only: index + 1 is the schema version stored in PRAGMA user_version.
const MIGRATIONS: string[] = [
  `CREATE TABLE engine_state (
     env TEXT NOT NULL CHECK (env IN ('demo','live')),
     key TEXT NOT NULL,
     value TEXT NOT NULL,
     PRIMARY KEY (env, key)
   )`,
  `CREATE TABLE scan_cycles (
     cycle_id TEXT PRIMARY KEY,
     env TEXT NOT NULL CHECK (env IN ('demo','live')),
     started_at INTEGER NOT NULL,
     finished_at INTEGER NOT NULL,
     regime TEXT NOT NULL,
     summary_json TEXT NOT NULL
   );
   CREATE INDEX idx_scan_cycles_env_started ON scan_cycles (env, started_at DESC);
   CREATE TABLE decision_events (
     id TEXT PRIMARY KEY,
     cycle_id TEXT NOT NULL,
     env TEXT NOT NULL CHECK (env IN ('demo','live')),
     ts INTEGER NOT NULL,
     stage TEXT NOT NULL,
     inst_id TEXT,
     outcome TEXT NOT NULL,
     reason_code TEXT NOT NULL,
     reason_text TEXT NOT NULL,
     metrics_json TEXT NOT NULL
   );
   CREATE INDEX idx_decision_events_cycle ON decision_events (cycle_id);
   CREATE INDEX idx_decision_events_inst_ts ON decision_events (inst_id, ts DESC);`,
  'CREATE INDEX idx_decision_events_env_ts ON decision_events (env, ts DESC)',
  `CREATE TABLE history_candles (
     inst_id TEXT NOT NULL,
     bar TEXT NOT NULL,
     ts INTEGER NOT NULL,
     open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL,
     vol_contracts REAL NOT NULL, vol_base REAL NOT NULL, vol_quote REAL NOT NULL,
     PRIMARY KEY (inst_id, bar, ts)
   ) WITHOUT ROWID;
   CREATE TABLE history_funding (
     inst_id TEXT NOT NULL,
     ts INTEGER NOT NULL,
     rate REAL NOT NULL,
     PRIMARY KEY (inst_id, ts)
   ) WITHOUT ROWID;
   CREATE TABLE backtest_reports (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     created_at INTEGER NOT NULL,
     config_hash TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('PASS','FAIL')),
     report_json TEXT NOT NULL
   );`,
  `CREATE TABLE xs_rebalances (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     env TEXT NOT NULL,
     boundary_ts INTEGER NOT NULL,
     status TEXT NOT NULL,
     equity REAL,
     book_json TEXT,
     note TEXT,
     created_at INTEGER NOT NULL,
     UNIQUE (env, boundary_ts)
   );
   CREATE TABLE xs_legs (
     rebalance_id INTEGER NOT NULL,
     inst_id TEXT NOT NULL,
     pos REAL NOT NULL,
     mark_px REAL,
     funding_fee REAL,
     ct_val REAL NOT NULL,
     PRIMARY KEY (rebalance_id, inst_id)
   );
   CREATE TABLE xs_fills (
     rebalance_id INTEGER NOT NULL,
     clord_id TEXT NOT NULL,
     inst_id TEXT NOT NULL,
     kind TEXT NOT NULL,
     side TEXT NOT NULL,
     sz REAL NOT NULL,
     ref_px REAL NOT NULL,
     ct_val REAL NOT NULL,
     status TEXT NOT NULL,
     fill_px REAL,
     fill_sz REAL,
     fee REAL,
     note TEXT,
     PRIMARY KEY (rebalance_id, clord_id)
   );`,
  'ALTER TABLE xs_fills ADD COLUMN venue_px REAL',
  `CREATE TABLE ai_reviews (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     env TEXT NOT NULL CHECK (env IN ('demo','live')),
     cycle_id TEXT NOT NULL,
     inst_id TEXT NOT NULL,
     direction TEXT NOT NULL,
     candle_ts INTEGER NOT NULL,
     mode TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     outcome TEXT NOT NULL CHECK (outcome IN ('approve','reduce','veto','jev_reject','error','budget')),
     stage TEXT NOT NULL,
     reason_code TEXT NOT NULL,
     size_multiplier REAL NOT NULL,
     candidate_json TEXT NOT NULL,
     jev_json TEXT,
     llm_called INTEGER NOT NULL DEFAULT 0,
     llm_prompt TEXT,
     llm_json TEXT,
     cost_usd REAL NOT NULL DEFAULT 0,
     note TEXT
   );
   CREATE INDEX idx_ai_reviews_key ON ai_reviews (env, inst_id, candle_ts, direction);
   CREATE INDEX idx_ai_reviews_day ON ai_reviews (env, created_at);
   CREATE TABLE shadow_outcomes (
     review_id INTEGER PRIMARY KEY,
     resolved_at INTEGER NOT NULL,
     filled INTEGER NOT NULL,
     net_r REAL,
     exit_reason TEXT
   );`,
  `CREATE TABLE trades (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     env TEXT NOT NULL CHECK (env IN ('demo','live')),
     inst_id TEXT NOT NULL,
     direction TEXT NOT NULL,
     cycle_id TEXT NOT NULL,
     candle_ts INTEGER NOT NULL,
     cl_ord_id TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('pending','open','closed','expired','failed')),
     contracts REAL NOT NULL,
     entry REAL NOT NULL,
     stop_loss REAL NOT NULL,
     take_profit REAL NOT NULL,
     ct_val REAL NOT NULL,
     size_mult REAL NOT NULL,
     risk_usd REAL NOT NULL,
     ord_id TEXT,
     expires_at INTEGER NOT NULL,
     created_at INTEGER NOT NULL,
     filled_at INTEGER,
     fill_px REAL,
     fill_sz REAL,
     be_moved INTEGER NOT NULL DEFAULT 0,
     closed_at INTEGER,
     close_px REAL,
     close_reason TEXT,
     pnl_usd REAL,
     note TEXT,
     UNIQUE (env, cl_ord_id)
   );
   CREATE INDEX idx_trades_env_status ON trades (env, status);
   CREATE TABLE equity_snapshots (
     env TEXT NOT NULL CHECK (env IN ('demo','live')),
     ts INTEGER NOT NULL,
     equity REAL NOT NULL,
     PRIMARY KEY (env, ts)
   ) WITHOUT ROWID;`,
  `CREATE TABLE ref_funding (
     inst_id TEXT NOT NULL,
     ts INTEGER NOT NULL,
     rate REAL NOT NULL,
     PRIMARY KEY (inst_id, ts)
   ) WITHOUT ROWID;`,
];

const currentVersion = (db: DatabaseSync) => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

export function migrate(db: DatabaseSync, migrations: string[] = MIGRATIONS): void {
  if (currentVersion(db) > migrations.length) throw new Error('Database schema is newer than this app version');
  // IMMEDIATE + re-read inside the lock: a rolling deploy may start a second instance on the same file.
  for (let v = currentVersion(db); v < migrations.length; v++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (currentVersion(db) === v) {
        db.exec(migrations[v]!);
        db.exec(`PRAGMA user_version = ${v + 1}`);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  return db;
}
