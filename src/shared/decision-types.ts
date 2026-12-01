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
  // cycle level
  | 'CYCLE_STARTED' | 'CYCLE_FAILED';

export type Metrics = Record<string, number | string | boolean | null>;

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
}
