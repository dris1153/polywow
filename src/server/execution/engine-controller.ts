import type { Candidate, CycleSummary, DecisionEvent } from '../../shared/decision-types';
import type { OkxEnv } from '../config';
import type { TradeStore } from '../db/trade-store';
import type { PortfolioLimits } from '../risk/portfolio-limits';
import { evaluateHalt } from '../risk/portfolio-limits';
import { equityRefs, runEntry } from './entry-pipeline';
import { eventFactory, type ExecutionPort, type MakeEvent } from './execution-port';
import { killAll } from './kill-switch';
import { PositionManager } from './position-manager';

export type EngineState = 'running' | 'paused' | 'halted';
type HaltKind = 'daily' | 'drawdown' | 'kill' | 'boot';

export const CONFIRM_TTL_MS = 15 * 60_000;
const SNAPSHOT_MS = 5 * 60_000;

export interface Awaiting {
  id: string;
  candidate: Candidate;
  sizeMult: number;
  cycleId: string;
  expiresAt: number;
}

export interface ControllerDeps {
  /** Read on every call: switching environment replaces the clients behind it. */
  port: () => ExecutionPort;
  store: TradeStore;
  limits: PortfolioLimits;
  emit: (events: DecisionEvent[]) => void;
  /** Rebuilds the OKX clients for another environment (the hub refuses live without a passing backtest). */
  switchEnv?: (env: OkxEnv) => Promise<unknown>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Pause / resume / kill / confirm / environment switch, and the periodic tick. State survives restarts; a fresh engine starts paused. */
export class EngineController {
  private awaiting = new Map<string, Awaiting>();
  private lastSnapshot = 0;
  private readonly now: () => number;
  private readonly factories = new Map<OkxEnv, MakeEvent>();

  constructor(private readonly deps: ControllerDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** One event factory per environment, so ids stay unique and events carry the environment they happened in. */
  private readonly make: MakeEvent = (...args) => {
    const env = this.env;
    if (!this.factories.has(env)) this.factories.set(env, eventFactory(env, this.now));
    return this.factories.get(env)!(...args);
  };

  private get env(): OkxEnv {
    return this.deps.port().env;
  }
  private read(key: string): string | null {
    return this.deps.store.getState(this.env, key);
  }
  private write(key: string, value: string): void {
    this.deps.store.setState(this.env, key, value);
  }

  get state(): EngineState {
    return (this.read('state') as EngineState | null) ?? 'paused';
  }
  get confirmMode(): boolean {
    return this.read('confirm_mode') === '1';
  }

  status() {
    return { env: this.env, state: this.state, haltReason: this.read('halt_reason'), confirmMode: this.confirmMode, awaiting: [...this.awaiting.values()], activeTrades: this.deps.store.active(this.env).length };
  }

  private manager(): PositionManager {
    return new PositionManager({ port: this.deps.port(), store: this.deps.store, make: this.make, now: this.now });
  }

  private halt(kind: HaltKind, reason: string): DecisionEvent[] {
    this.write('state', 'halted');
    this.write('halt_kind', kind);
    this.write('halt_reason', reason);
    return [this.make('engine', 'manage', null, 'error', 'ENGINE_HALTED', reason)];
  }

  /** Boot: position mode must be net (it is only changed when nothing is open), then reconcile before accepting entries. */
  async start(): Promise<void> {
    const port = this.deps.port();
    const events: DecisionEvent[] = [];
    try {
      if ((await port.posMode()) !== 'net_mode') {
        const idle = (await port.positions()).every((p) => p.pos === 0) && (await port.pendingOrderCount()) === 0;
        if (idle) await port.setNetMode();
        else events.push(...this.halt('boot', 'Account is not in net position mode and has open positions or orders; set net mode by hand'));
      }
      events.push(...(await this.manager().tick()));
    } catch (err) {
      events.push(...this.halt('boot', `Boot checks failed: ${err instanceof Error ? err.message : String(err)}`));
    }
    this.deps.emit(events);
  }

  /** Approved candidates of one scan cycle: entered now, or queued for manual confirmation. */
  async onCandidates(summary: CycleSummary): Promise<void> {
    const events: DecisionEvent[] = [];
    for (const review of summary.aiReviews ?? []) {
      if (review.decision === 'reject') continue;
      const c = summary.candidates.find((x) => x.instId === review.instId && x.direction === review.direction);
      if (!c) continue;
      if (this.state !== 'running') events.push(this.make(summary.cycleId, 'execution', c.instId, 'reject', this.state === 'halted' ? 'TRADING_HALTED' : 'ENGINE_PAUSED', `Engine is ${this.state}${this.read('halt_reason') ? `: ${this.read('halt_reason')}` : ''}; no new entries`));
      else if (this.confirmMode) {
        const id = `${summary.cycleId}:${c.instId}`;
        this.awaiting.set(id, { id, candidate: c, sizeMult: review.sizeMultiplier, cycleId: summary.cycleId, expiresAt: this.now() + CONFIRM_TTL_MS });
        events.push(this.make(summary.cycleId, 'execution', c.instId, 'info', 'AWAITING_CONFIRM', `Waiting for approval (${CONFIRM_TTL_MS / 60_000} min)`));
      } else events.push(...(await this.enter(c, review.sizeMultiplier, summary.cycleId)));
    }
    this.deps.emit(events);
  }

  private enter(c: Candidate, sizeMult: number, cycleId: string): Promise<DecisionEvent[]> {
    return runEntry({ port: this.deps.port(), store: this.deps.store, limits: this.deps.limits, make: this.make, now: this.now, peakSince: Number(this.read('peak_since') ?? 0) }, c, sizeMult, cycleId);
  }

  async approve(id: string): Promise<boolean> {
    const item = this.awaiting.get(id);
    if (!item || this.state !== 'running') return false;
    this.awaiting.delete(id);
    if (this.now() >= item.expiresAt) return false;
    this.deps.emit(await this.enter(item.candidate, item.sizeMult, item.cycleId));
    return true;
  }

  reject(id: string): boolean {
    const item = this.awaiting.get(id);
    if (!item) return false;
    this.awaiting.delete(id);
    this.deps.emit([this.make(item.cycleId, 'execution', item.candidate.instId, 'reject', 'CONFIRM_REJECTED', 'Rejected by the operator')]);
    return true;
  }

  /** Every minute: halt rules, equity snapshot, trade reconciliation and management, confirm expiry. Management continues while paused or halted. */
  async tick(): Promise<void> {
    const events: DecisionEvent[] = [];
    const now = this.now();
    for (const [id, a] of this.awaiting) {
      if (now >= a.expiresAt) {
        this.awaiting.delete(id);
        events.push(this.make(a.cycleId, 'execution', a.candidate.instId, 'reject', 'CONFIRM_TIMEOUT', 'Not approved in time'));
      }
    }
    try {
      const { equity } = await this.deps.port().account();
      if (now - this.lastSnapshot >= SNAPSHOT_MS) {
        this.deps.store.saveEquity(this.env, now, equity);
        this.lastSnapshot = now;
      }
      const refs = equityRefs(this.deps.store, this.env, equity, now, Number(this.read('peak_since') ?? 0));
      const reason = evaluateHalt({ openInstIds: [], equity, ...refs }, this.deps.limits);
      if (reason && this.state === 'running') events.push(...this.halt(reason.startsWith('Daily') ? 'daily' : 'drawdown', reason));
      else if (!reason && this.state === 'halted' && this.read('halt_kind') === 'daily') events.push(...this.resumeNow('New UTC day: the daily loss limit no longer applies'));
    } catch (err) {
      events.push(this.make('engine', 'manage', null, 'error', 'ENGINE_HALTED', `Account check failed: ${err instanceof Error ? err.message : String(err)}`));
    }
    events.push(...(await this.manager().tick().catch(() => [])));
    this.deps.emit(events);
  }

  pause(): void {
    if (this.state === 'running') this.write('state', 'paused');
    this.deps.emit([this.make('engine', 'manage', null, 'info', 'ENGINE_PAUSED', 'Paused: no new entries; open positions keep being managed')]);
  }

  private resumeNow(text: string): DecisionEvent[] {
    if (this.read('halt_kind') === 'drawdown') this.write('peak_since', String(this.now())); // measure the next drawdown from here
    this.write('state', 'running');
    return [this.make('engine', 'manage', null, 'info', 'ENGINE_RESUMED', text)];
  }

  resume(): void {
    this.deps.emit(this.resumeNow('Resumed by the operator'));
  }

  setConfirmMode(on: boolean): void {
    this.write('confirm_mode', on ? '1' : '0');
  }

  async kill(confirm: unknown): Promise<{ ok: boolean; flat?: boolean }> {
    if (confirm !== 'KILL') return { ok: false };
    this.deps.emit(this.halt('kill', 'Kill switch used'));
    this.awaiting.clear();
    const { flat, events } = await killAll({ port: this.deps.port(), store: this.deps.store, manager: this.manager(), make: this.make, sleep: this.deps.sleep, now: this.now });
    this.deps.emit(events);
    return { ok: true, flat };
  }

  /** Only while paused or halted with nothing in flight; the hub itself refuses live when the backtest gate fails. */
  async switchEnv(target: OkxEnv): Promise<{ ok: boolean; reason?: string }> {
    if (!this.deps.switchEnv) return { ok: false, reason: 'Environment switching is not available' };
    if (this.state === 'running') return { ok: false, reason: 'Pause the engine first' };
    if (this.deps.store.active(this.env).length > 0) return { ok: false, reason: 'Trades are still open or pending' };
    try {
      await this.deps.switchEnv(target);
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
    this.awaiting.clear();
    this.lastSnapshot = 0;
    return { ok: true };
  }
}
