import { randomBytes } from 'node:crypto';
import { SCAN_STAGES, type DecisionEvent, type Metrics, type Outcome, type ReasonCode, type Stage } from '../../shared/decision-types';

type ScanStage = (typeof SCAN_STAGES)[number];

/** Collects events and funnel counts. Every pair gets exactly one pass/reject per stage it enters. */
export class CycleRecorder {
  readonly events: DecisionEvent[] = [];
  readonly counts = Object.fromEntries(SCAN_STAGES.map((s) => [s, { in: 0, pass: 0 }])) as Record<ScanStage, { in: number; pass: number }>;
  private seq = 0;
  dataErrors = 0;

  constructor(
    readonly cycleId: string,
    private readonly env: 'demo' | 'live',
    private readonly now: () => number,
  ) {}

  static newCycleId(now: number): string {
    return `${now.toString(36)}-${randomBytes(3).toString('hex')}`;
  }

  pass(stage: ScanStage, instId: string, reasonCode: ReasonCode, reasonText: string, metrics: Metrics = {}): void {
    this.counts[stage].in++;
    this.counts[stage].pass++;
    this.push(stage, instId, 'pass', reasonCode, reasonText, metrics);
  }

  reject(stage: ScanStage, instId: string, reasonCode: ReasonCode, reasonText: string, metrics: Metrics = {}): void {
    this.counts[stage].in++;
    if (reasonCode === 'DATA_ERROR' || reasonCode === 'STALE_CANDLES') this.dataErrors++;
    this.push(stage, instId, 'reject', reasonCode, reasonText, metrics);
  }

  /** Cycle-level notes and failures; not counted in the funnel. */
  note(stage: Stage, outcome: 'info' | 'error', reasonCode: ReasonCode, reasonText: string, metrics: Metrics = {}): void {
    this.push(stage, null, outcome, reasonCode, reasonText, metrics);
  }

  private push(stage: Stage, instId: string | null, outcome: Outcome, reasonCode: ReasonCode, reasonText: string, metrics: Metrics): void {
    this.events.push({ id: `${this.cycleId}-${String(this.seq++).padStart(5, '0')}`, cycleId: this.cycleId, env: this.env, ts: this.now(), stage, instId, outcome, reasonCode, reasonText, metrics });
  }
}
