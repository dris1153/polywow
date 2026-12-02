// Contract shared by the scanner, the AI gate, the executor and the dashboard. Keep it JSON-serializable.

export type Stage =
  | 'cycle'
  | 'universe'
  | 'liquidity'
  | 'regime'
  | 'setup'
  | 'filter'
  | 'rank'
  | 'jev'
  | 'llm'
  | 'risk'
  | 'execution'
  | 'manage';

/** Stages the scanner funnel covers, in order. Later stages are added by the AI gate and executor. */
export const SCAN_STAGES = ['universe', 'liquidity', 'regime', 'setup', 'filter', 'rank'] as const satisfies readonly Stage[];

export type Outcome = 'pass' | 'reject' | 'info' | 'error';

export type ReasonCode =
  // universe
  | 'UNIVERSE_OK' | 'NOT_LIVE' | 'NEW_LISTING' | 'NO_TICKER'
  // liquidity
  | 'LIQUID' | 'LOW_VOLUME' | 'WIDE_SPREAD' | 'NOT_TOP_VOLUME'
  // regime
  | 'REGIME_OK' | 'REGIME_CHOP' | 'REGIME_SHOCK' | 'REGIME_UNKNOWN'
  // setup
  | 'SETUP_FOUND' | 'NO_SETUP' | 'DATA_ERROR' | 'STALE_CANDLES'
  // filter
  | 'FILTERS_OK' | 'AGAINST_REGIME' | 'FUNDING_CROWDED' | 'LOW_VOLATILITY' | 'OVEREXTENDED' | 'BAD_RISK_DISTANCE'
  | 'HAS_POSITION' | 'PORTFOLIO_FULL' | 'TRADING_HALTED'
  // rank
  | 'RANKED' | 'SCORE_LOW' | 'NOT_TOP_N'
  // ai gate: verdicts
  | 'JEV_OK' | 'JEV_REJECT' | 'LLM_APPROVE' | 'LLM_REDUCE' | 'LLM_VETO'
  // ai gate: fail-closed reasons (the AI stage could not give an answer, so there is no trade)
  | 'AI_NOT_CONFIGURED' | 'AI_TIMEOUT' | 'AI_AUTH_ERROR' | 'AI_RATE_LIMITED' | 'AI_BAD_RESPONSE' | 'AI_ERROR' | 'AI_BUDGET_EXHAUSTED'
  // risk
  | 'RISK_OK' | 'SIZE_BELOW_MIN' | 'INSUFFICIENT_MARGIN' | 'EXPOSURE_LIMIT' | 'SL_BEYOND_LIQUIDATION'
  // execution
  | 'ORDER_PLACED' | 'ORDER_REJECTED' | 'ORDER_FILLED' | 'ORDER_EXPIRED' | 'EXECUTION_OFF' | 'ENGINE_PAUSED' | 'AWAITING_CONFIRM' | 'CONFIRM_REJECTED' | 'CONFIRM_TIMEOUT'
  // manage (open positions and the engine itself)
  | 'BE_MOVED' | 'TIME_STOP' | 'POSITION_CLOSED' | 'SL_MISSING_FIXED' | 'KILL_SWITCH' | 'ENGINE_HALTED' | 'ENGINE_RESUMED'
  // cycle level
  | 'CYCLE_STARTED' | 'CYCLE_FAILED';

export type Metrics = Record<string, number | string | boolean | null>;

export type CheckUnit = 'usd' | 'pct' | 'atr' | 'days' | 'score' | 'rank';

/**
 * The numeric check behind a pass or reject: `value` must be >= `threshold` (kind 'min') or <= it (kind 'max').
 * Events spread this into their metrics so the UI can draw value-versus-threshold without parsing text.
 */
export const check = (value: number, threshold: number, kind: 'min' | 'max', unit: CheckUnit) => ({ value, threshold, kind, unit });

export interface DecisionEvent {
  id: string;
  cycleId: string;
  env: 'demo' | 'live';
  ts: number;
  stage: Stage;
  instId: string | null;
  outcome: Outcome;
  reasonCode: ReasonCode;
  reasonText: string;
  metrics: Metrics;
}

export type Direction = 'long' | 'short';
export type SetupType = 'trend_pullback' | 'breakout';
export type Regime = 'bull' | 'bear' | 'chop' | 'shock' | 'unknown';

export interface Candidate {
  instId: string;
  direction: Direction;
  setup: SetupType;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  rr: number;
  score: number;
  scoreBreakdown: Record<string, number>;
  /** Human-readable, declarative sentences; also the AI gate's input. */
  facts: string[];
  /** Open time of the 1H candle that produced the signal. */
  candleTs: number;
}

/** What the AI gate decided for one ranked candidate; phase 6 trades only `approve` and `reduce`. */
export interface AiReview {
  instId: string;
  direction: Direction;
  decision: 'approve' | 'reduce' | 'reject';
  /** 1 for approve, 0.5 for reduce, 0 for reject. */
  sizeMultiplier: number;
  /** Stage that made the decision. */
  stage: 'jev' | 'llm';
  reasonCode: ReasonCode;
}

export interface CycleSummary {
  cycleId: string;
  env: 'demo' | 'live';
  startedAt: number;
  finishedAt: number;
  regime: Regime;
  regimeFacts: string[];
  /** 'failed' when the cycle aborted; consumers must not treat an empty candidate list as "nothing to do" then. */
  status: 'ok' | 'failed';
  /** Pairs rejected for DATA_ERROR / STALE_CANDLES; a high count means the cycle ran on unreliable data. */
  dataErrors: number;
  stageCounts: Record<(typeof SCAN_STAGES)[number], { in: number; pass: number }>;
  candidates: Candidate[];
  /** Present when the AI gate ran (AI_GATE_MODE is not "off"); one entry per candidate. */
  aiReviews?: AiReview[];
}
