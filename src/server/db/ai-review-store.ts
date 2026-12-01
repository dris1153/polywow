import type { DatabaseSync } from 'node:sqlite';
import type { Candidate, Direction, ReasonCode } from '../../shared/decision-types';
import type { AiMode, JevResult, LlmResult } from '../ai/ai-types';

export type ReviewOutcome = 'approve' | 'reduce' | 'veto' | 'jev_reject' | 'error' | 'budget';

/** Outcomes that are a real AI judgement; errors and budget stops are retried next cycle and never cached or shadow-tracked. */
export const JUDGED: readonly ReviewOutcome[] = ['approve', 'reduce', 'veto', 'jev_reject'];

export interface ReviewRecord {
  env: 'demo' | 'live';
  cycleId: string;
  candidate: Candidate;
  mode: AiMode;
  createdAt: number;
  outcome: ReviewOutcome;
  stage: 'jev' | 'llm';
  reasonCode: ReasonCode;
  sizeMultiplier: number;
  jev: JevResult | null;
  llmCalled: boolean;
  llmPrompt: string | null;
  llm: LlmResult | null;
  costUsd: number;
  /** Why a stage failed (error and budget outcomes). */
  note: string | null;
}

export interface StoredReview extends ReviewRecord {
  id: number;
}

export interface Shadow {
  filled: boolean;
  netR: number | null;
  exitReason: string | null;
}

export interface OutcomeStats {
  outcome: ReviewOutcome;
  reviewed: number;
  resolved: number;
  filled: number;
  avgNetR: number | null;
}

type Row = Record<string, string | number | null>;

const toStored = (r: Row): StoredReview => ({
  id: r.id as number,
  env: r.env as 'demo' | 'live',
  cycleId: r.cycle_id as string,
  candidate: JSON.parse(r.candidate_json as string),
  mode: r.mode as AiMode,
  createdAt: r.created_at as number,
  outcome: r.outcome as ReviewOutcome,
  stage: r.stage as 'jev' | 'llm',
  reasonCode: r.reason_code as ReasonCode,
  sizeMultiplier: r.size_multiplier as number,
  jev: r.jev_json ? JSON.parse(r.jev_json as string) : null,
  llmCalled: r.llm_called === 1,
  llmPrompt: r.llm_prompt as string | null,
  llm: r.llm_json ? JSON.parse(r.llm_json as string) : null,
  costUsd: r.cost_usd as number,
  note: r.note as string | null,
});

export class AiReviewStore {
  constructor(private readonly db: DatabaseSync) {}

  save(r: ReviewRecord): void {
    this.db
      .prepare(
        `INSERT INTO ai_reviews (env, cycle_id, inst_id, direction, candle_ts, mode, created_at, outcome, stage, reason_code, size_multiplier, candidate_json, jev_json, llm_called, llm_prompt, llm_json, cost_usd, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(r.env, r.cycleId, r.candidate.instId, r.candidate.direction, r.candidate.candleTs, r.mode, r.createdAt, r.outcome, r.stage, r.reasonCode, r.sizeMultiplier, JSON.stringify(r.candidate), r.jev ? JSON.stringify(r.jev) : null, r.llmCalled ? 1 : 0, r.llmPrompt, r.llm ? JSON.stringify(r.llm) : null, r.costUsd, r.note);
  }

  /** A previous judgement for the same signal candle, so a rescan or restart never pays twice. */
  cached(env: string, mode: AiMode, instId: string, candleTs: number, direction: Direction): StoredReview | null {
    const row = this.db
      .prepare(`SELECT * FROM ai_reviews WHERE env = ? AND mode = ? AND inst_id = ? AND candle_ts = ? AND direction = ? AND outcome IN (${JUDGED.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 1`)
      .get(env, mode, instId, candleTs, direction, ...JUDGED) as Row | undefined;
    return row ? toStored(row) : null;
  }

  /** LLM calls and spend since `since`, counting every attempt that reached the API. */
  usage(env: string, since: number): { calls: number; usd: number } {
    return this.db.prepare('SELECT COALESCE(SUM(llm_called), 0) AS calls, COALESCE(SUM(cost_usd), 0) AS usd FROM ai_reviews WHERE env = ? AND created_at >= ?').get(env, since) as { calls: number; usd: number };
  }

  recent(env: string, instId: string | undefined, limit: number): StoredReview[] {
    const rows = this.db
      .prepare(`SELECT * FROM ai_reviews WHERE env = ? ${instId ? 'AND inst_id = ?' : ''} ORDER BY id DESC LIMIT ?`)
      .all(...(instId ? [env, instId, limit] : [env, limit])) as Row[];
    return rows.map(toStored);
  }

  /** Judged reviews whose hypothetical trade has not been resolved yet, oldest first. */
  unresolved(env: string, limit: number): StoredReview[] {
    const rows = this.db
      .prepare(`SELECT * FROM ai_reviews WHERE env = ? AND outcome IN (${JUDGED.map(() => '?').join(',')}) AND id NOT IN (SELECT review_id FROM shadow_outcomes) ORDER BY id LIMIT ?`)
      .all(env, ...JUDGED, limit) as Row[];
    return rows.map(toStored);
  }

  saveShadow(reviewId: number, resolvedAt: number, s: Shadow): void {
    this.db.prepare('INSERT OR REPLACE INTO shadow_outcomes (review_id, resolved_at, filled, net_r, exit_reason) VALUES (?, ?, ?, ?, ?)').run(reviewId, resolvedAt, s.filled ? 1 : 0, s.netR, s.exitReason);
  }

  /** Average net R of the hypothetical trades per AI outcome: is a veto really worse than an approval? */
  stats(env: string): OutcomeStats[] {
    const rows = this.db
      .prepare(
        `SELECT r.outcome AS outcome, COUNT(*) AS reviewed, COUNT(s.review_id) AS resolved, COALESCE(SUM(s.filled), 0) AS filled, AVG(CASE WHEN s.filled = 1 THEN s.net_r END) AS avg_net_r
         FROM ai_reviews r LEFT JOIN shadow_outcomes s ON s.review_id = r.id
         WHERE r.env = ? AND r.outcome IN (${JUDGED.map(() => '?').join(',')}) GROUP BY r.outcome`,
      )
      .all(env, ...JUDGED) as Row[];
    return rows.map((r) => ({ outcome: r.outcome as ReviewOutcome, reviewed: r.reviewed as number, resolved: r.resolved as number, filled: r.filled as number, avgNetR: r.avg_net_r as number | null }));
  }
}
