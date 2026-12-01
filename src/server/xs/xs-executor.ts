import type { OkxEnv } from '../config';
import type { FillRow, XsStore } from '../db/xs-store';
import { OkxAmbiguousError } from '../okx/okx-rest-client';
import type { OrderRef, PlaceOrderParams } from '../okx/okx-trade-api';
import { optNum, type Instrument, type OrderAck, type Position, type Raw } from '../okx/okx-types';
import { indexPair, selectBook, xsConfig, type XsConfig, type XsPair } from '../backtest/xs-momentum';
import { formatSz, planOrders, type Spec } from './xs-plan';

export const WEEK_MS = 7 * 24 * 3_600_000;
const H1 = 3_600_000;
const START_DELAY_MS = 60_000;
/** A rebalance is not traded later than this after its boundary; the ranking would no longer match the reference prices. */
export const MAX_LATE_MS = 6 * H1;
const POLLS = 8;
/** Share of ranked pairs that must have the candle closing at the boundary before a book is trusted. */
const MIN_FRESH_SHARE = 0.9;

export interface XsExchange {
  env: OkxEnv;
  /** Every instrument, whatever its state (closing a position needs the contract size of a suspended one too). */
  instruments(): Promise<Instrument[]>;
  /** USDT collateral: in single-currency margin mode other assets cannot margin USDT swaps. */
  equity(): Promise<number>;
  lastPrices(): Promise<Map<string, number>>;
  positions(): Promise<Position[]>;
  place(params: PlaceOrderParams): Promise<OrderAck>;
  order(ref: OrderRef): Promise<Raw | null>;
  cancel(ref: OrderRef): Promise<unknown>;
}

export interface XsDeps {
  exchange: () => XsExchange;
  store: XsStore;
  /** Pulls fresh real-market candles into the history cache. */
  refreshHistory(): Promise<void>;
  loadPairs(allowed: Set<string>): XsPair[];
  now(): number;
  /** First weekly boundary that counts as forward (out-of-sample). */
  forwardStart: number;
  sleep?(ms: number): Promise<void>;
  cfg?: XsConfig;
  idPrefix?: string;
}

const FINAL_STATES = new Set(['filled', 'canceled', 'mmp_canceled']);

/** Weekly demo rebalance of the pre-registered momentum book. Idempotent: the plan is persisted before any order is sent. */
export class XsExecutor {
  private running = false;

  constructor(private readonly deps: XsDeps) {}

  /** Safe to call as often as you like; does nothing outside the 6h window after a weekly boundary or once the week is done. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.step();
    } finally {
      this.running = false;
    }
  }

  private async step(): Promise<void> {
    const { store, now, forwardStart } = this.deps;
    const env = this.deps.exchange().env;
    if (env !== 'demo') throw new Error('The momentum forward test only runs on the OKX demo account');
    const nowMs = now();
    const boundary = Math.floor(nowMs / WEEK_MS) * WEEK_MS;

    // Finish unresolved rebalances first (earlier weeks are always past their window), so the book we plan from is settled.
    for (const open of store.openRebalances(env)) await this.execute(open.id, nowMs - open.boundaryTs > MAX_LATE_MS);

    if (boundary < forwardStart || nowMs < boundary + START_DELAY_MS || store.rebalance(env, boundary)) return;
    if (nowMs - boundary > MAX_LATE_MS) {
      store.create(env, boundary, 'missed', null, null, 'not running within 6h of the boundary; not traded late', nowMs);
      return;
    }
    await this.execute(await this.plan(env, boundary, nowMs), false);
  }

  /** Throws (retried every tick until the window closes) when candle data does not reach the boundary: a data fault must not become a trade. */
  private async freshPairs(boundary: number, live: Set<string>): Promise<XsPair[]> {
    const fresh = (pairs: XsPair[]) => pairs.length > 0 && pairs.filter((p) => p.candles.findLast((c) => c.ts <= boundary - H1)?.ts === boundary - H1).length >= MIN_FRESH_SHARE * pairs.length;
    let pairs = this.deps.loadPairs(live);
    if (!fresh(pairs)) {
      await this.deps.refreshHistory();
      pairs = this.deps.loadPairs(live);
      if (!fresh(pairs)) throw new Error(`Candle history does not reach ${new Date(boundary).toISOString()} yet; not trading on stale data`);
    }
    return pairs;
  }

  private async plan(env: OkxEnv, boundary: number, nowMs: number): Promise<number> {
    const { store, cfg = xsConfig, idPrefix } = this.deps;
    const ex = this.deps.exchange();
    const specs = await this.specs();
    const live = new Set([...specs].filter(([, i]) => i.state === 'live').map(([id]) => id));
    const book = selectBook((await this.freshPairs(boundary, live)).map(indexPair), boundary, cfg);
    const [equity, positions, venuePrices] = await Promise.all([ex.equity(), ex.positions(), ex.lastPrices()]);
    const managed = store.managedInstruments(env);
    const orders = planOrders({ boundaryTs: boundary, book, managed, positions, specs, equity, venuePrices, cfg, idPrefix });
    const legs = positions
      .filter((p) => p.pos !== 0 && managed.has(p.instId))
      .map((p) => ({ instId: p.instId, pos: p.pos, markPx: p.markPx, fundingFee: p.fundingFee, ctVal: specs.get(p.instId)?.ctVal ?? 1 }));
    return store.savePlan(env, boundary, equity, { eligible: book.ranked.length, longs: book.longs.map((r) => r.id), shorts: book.shorts.map((r) => r.id) }, legs, orders, nowMs);
  }

  private async specs(): Promise<Map<string, Instrument>> {
    return new Map((await this.deps.exchange().instruments()).map((i) => [i.instId, i]));
  }

  private async execute(id: number, expired: boolean): Promise<void> {
    const { store } = this.deps;
    const specs = await this.specs();
    for (const f of store.fills(id)) {
      if (f.status !== 'planned' && f.status !== 'sent') continue;
      if (f.kind === 'open') {
        // In net mode an open sent while the old position is still there would shrink it instead of flipping it.
        const close = store.fills(id).find((x) => x.instId === f.instId && x.kind === 'close');
        if (close && close.status === 'failed') {
          store.updateFill(id, f.clOrdId, { status: 'failed', note: 'the close of the previous position failed' });
          continue;
        }
        if (close && close.status !== 'filled') continue;
      }
      await this.send(id, f, specs.get(f.instId), expired);
    }
    if (store.fills(id).some((f) => f.status === 'planned' || f.status === 'sent')) return; // retried on the next tick
    await this.reconcile(id);
  }

  private async send(id: number, f: FillRow, spec: Spec | undefined, expired: boolean): Promise<void> {
    const { store } = this.deps;
    const ex = this.deps.exchange();
    if (ex.env !== 'demo') throw new Error('The momentum forward test only runs on the OKX demo account');
    const ref: OrderRef = { instId: f.instId, clOrdId: f.clOrdId };
    let order = await ex.order(ref);
    if (!order) {
      if (expired || !spec) return store.updateFill(id, f.clOrdId, { status: 'failed', note: expired ? 'expired before sending' : 'instrument not listed' });
      try {
        await ex.place({ instId: f.instId, tdMode: 'cross', side: f.side, ordType: 'market', sz: formatSz(f.sz, spec), clOrdId: f.clOrdId, reduceOnly: f.kind === 'close' ? true : undefined });
        store.updateFill(id, f.clOrdId, { status: 'sent' });
      } catch (err) {
        // A rejection can still leave an order behind (e.g. duplicate clOrdId), so always look it up before giving up.
        if (!(err instanceof OkxAmbiguousError) && !(await ex.order(ref))) return store.updateFill(id, f.clOrdId, { status: 'failed', note: err instanceof Error ? err.message : String(err) });
        store.updateFill(id, f.clOrdId, { status: 'sent', note: 'outcome unknown; looked up by clOrdId' });
      }
      order = await this.awaitOrder(ref);
    }
    if (!order) return expired ? store.updateFill(id, f.clOrdId, { status: 'failed', note: 'order unknown to OKX' }) : undefined;
    await this.settle(id, f, ref, order, expired);
  }

  /** Records what the exchange says; once the window is over a working order is cancelled and whatever filled is kept. */
  private async settle(id: number, f: FillRow, ref: OrderRef, order: Raw, expired: boolean): Promise<void> {
    const { store } = this.deps;
    let o = order;
    if (!FINAL_STATES.has(o.state) && expired) {
      await this.deps.exchange().cancel(ref).catch(() => undefined); // never leave a stale market order resting
      o = (await this.deps.exchange().order(ref)) ?? o;
    }
    const qty = optNum(o.accFillSz) ?? 0;
    const common = { fillPx: optNum(o.avgPx), fillSz: qty, fee: optNum(o.fee) };
    const closed = FINAL_STATES.has(o.state) || expired;
    if (o.state === 'filled' || (closed && qty > 0)) store.updateFill(id, f.clOrdId, { status: 'filled', ...common, note: qty < f.sz ? `partial fill ${qty}/${f.sz}` : null });
    else if (closed) store.updateFill(id, f.clOrdId, { status: 'failed', ...common, note: FINAL_STATES.has(o.state) ? `order ${o.state}` : 'not filled in time; cancelled' });
  }

  private sleep(ms: number): Promise<void> {
    return this.deps.sleep ? this.deps.sleep(ms) : new Promise<void>((r) => setTimeout(r, ms));
  }

  private async awaitOrder(ref: OrderRef): Promise<Raw | null> {
    let order: Raw | null = null;
    for (let i = 0; i < POLLS; i++) {
      order = await this.deps.exchange().order(ref);
      if (order && FINAL_STATES.has(order.state)) break;
      await this.sleep(1000);
    }
    return order;
  }

  /** Positions must equal what they were before trading plus what filled; any difference needs a human. */
  private async reconcile(id: number): Promise<void> {
    const { store } = this.deps;
    const fills = store.fills(id);
    const expected = new Map(store.legs(id).map((l) => [l.instId, l.pos]));
    for (const f of fills) if (f.status === 'filled') expected.set(f.instId, (expected.get(f.instId) ?? 0) + (f.side === 'buy' ? 1 : -1) * (f.fillSz ?? 0));
    for (const f of fills) if (f.status !== 'skipped' && !expected.has(f.instId)) expected.set(f.instId, 0);

    let problems: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const actual = new Map((await this.deps.exchange().positions()).map((p) => [p.instId, p.pos]));
      problems = [...expected].filter(([instId, pos]) => Math.abs((actual.get(instId) ?? 0) - pos) > 1e-9).map(([instId, pos]) => `${instId} expected ${pos} got ${actual.get(instId) ?? 0}`);
      if (problems.length === 0) break;
      if (attempt === 0) await this.sleep(3000); // the positions endpoint can lag the fills by a moment
    }
    const failed = fills.filter((f) => f.status === 'failed').map((f) => `${f.instId} ${f.kind} failed: ${f.note ?? ''}`);
    const issues = [...failed, ...problems];
    store.setStatus(id, issues.length ? 'failed' : 'executed', issues.length ? issues.join('; ') : undefined);
  }
}
