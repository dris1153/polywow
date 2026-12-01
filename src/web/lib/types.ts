import type { AiReview, CycleSummary, DecisionEvent } from '../../shared/decision-types';
import type { Position } from '../../server/okx/okx-types';
import type { Trade } from '../../server/db/trade-store';
import type { BacktestReport } from '../../server/backtest/backtest-gate';
import type { OutcomeStats, StoredReview } from '../../server/db/ai-review-store';

export type { AiReview, BacktestReport, CycleSummary, DecisionEvent, OutcomeStats, StoredReview, Trade };

export interface Status {
  env: 'demo' | 'live';
  equity: number | null;
  scanning: boolean;
  executionEnabled: boolean;
  ai: { mode: string; jev: boolean; llm: boolean; model: string };
  okxSyncAgeMs: number;
}

export interface EngineStatus {
  enabled: boolean;
  env?: 'demo' | 'live';
  state?: 'running' | 'paused' | 'halted';
  haltReason?: string | null;
  confirmMode?: boolean;
  awaiting?: { id: string; candidate: { instId: string }; expiresAt: number }[];
  activeTrades?: number;
}

export type PositionRow = Position & { engine: boolean };

export interface GateInfo {
  configHash: string;
  latest: { id: number; createdAt: number; configHash: string; status: 'PASS' | 'FAIL' } | null;
  allowed: boolean;
  reason: string;
}
