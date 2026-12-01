import type { Candidate, DecisionEvent } from '../../shared/decision-types';
import type { TradeStore } from '../db/trade-store';
import { assessEntry } from '../risk/risk-engine';
import type { PortfolioLimits } from '../risk/portfolio-limits';
import type { ExecutionPort, MakeEvent } from './execution-port';
import { OrderExecutor } from './order-executor';

const DAY_MS = 86_400_000;

/** Day-start and peak equity the halt rules compare against. Peak is measured from `peakSince` (reset on a manual resume after a drawdown halt). */
export function equityRefs(store: TradeStore, env: string, equity: number, now: number, peakSince: number): { dayStartEquity: number; peakEquity: number } {
  const dayStart = Math.floor(now / DAY_MS) * DAY_MS;
  return { dayStartEquity: store.firstEquityAfter(env, dayStart) ?? equity, peakEquity: Math.max(store.peakEquity(env, peakSince) ?? equity, equity) };
}

export interface EntryEnv {
  port: ExecutionPort;
  store: TradeStore;
  limits: PortfolioLimits;
  make: MakeEvent;
  now: () => number;
  peakSince: number;
}

/** Risk check, sizing and order placement for one approved candidate. Returns the risk and execution events; never throws. */
export async function runEntry(e: EntryEnv, c: Candidate, sizeMult: number, cycleId: string): Promise<DecisionEvent[]> {
  const { port, store, make } = e;
  try {
    const [specs, account, positions] = await Promise.all([port.specs(), port.account(), port.positions()]);
    const spec = specs.get(c.instId);
    if (!spec || spec.state !== 'live') return [make(cycleId, 'risk', c.instId, 'reject', 'ORDER_REJECTED', `${c.instId} is not tradable on ${port.env}`)];

    const open = positions.filter((p) => p.pos !== 0).map((p) => ({ instId: p.instId, notional: Math.abs(p.pos) * (specs.get(p.instId)?.ctVal ?? 1) * (p.markPx ?? p.avgPx ?? 0) }));
    for (const t of store.active(port.env)) if (!open.some((o) => o.instId === t.instId)) open.push({ instId: t.instId, notional: t.contracts * t.ctVal * t.entry });

    const refs = equityRefs(store, port.env, account.equity, e.now(), e.peakSince);
    const decision = assessEntry({ instId: c.instId, entry: c.entry, stopLoss: c.stopLoss, direction: c.direction, sizeMult, account: { ...account, ...refs }, open, spec, limits: e.limits });
    if (!decision.ok) return [make(cycleId, 'risk', c.instId, 'reject', decision.reasonCode, decision.reasonText)];

    const events = [make(cycleId, 'risk', c.instId, 'pass', 'RISK_OK', `${decision.contracts} contracts, risk ${decision.riskUsd.toFixed(2)} USDT, notional ${decision.notional.toFixed(0)}`, { contracts: decision.contracts, riskUsd: decision.riskUsd, notional: decision.notional, margin: decision.margin, sizeMult })];
    const res = await new OrderExecutor(port, store, e.now).enter({ candidate: c, cycleId, contracts: decision.contracts, riskUsd: decision.riskUsd, sizeMult, spec });
    if (!res.ok) events.push(make(cycleId, 'execution', c.instId, 'reject', res.reasonCode, res.reasonText));
    else if (res.duplicate) events.push(make(cycleId, 'execution', c.instId, 'info', 'ORDER_PLACED', 'This signal was already entered; no second order'));
    else events.push(make(cycleId, 'execution', c.instId, 'pass', 'ORDER_PLACED', `Post-only ${c.direction} ${decision.contracts} @ ${c.entry} with exchange-side SL ${c.stopLoss} / TP ${c.takeProfit}`, { clOrdId: res.trade.clOrdId }));
    return events;
  } catch (err) {
    return [make(cycleId, 'execution', c.instId, 'error', 'ORDER_REJECTED', `Entry failed: ${err instanceof Error ? err.message : String(err)}`)];
  }
}
