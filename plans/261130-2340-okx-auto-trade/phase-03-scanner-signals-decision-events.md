---
phase: 3
title: "Scanner, Signals & Decision Events"
status: completed
priority: P1
effort: "2.5d"
dependencies: [2]
---

# Phase 3: Scanner, Signals & Decision Events

## Context Links
- [Brainstorm: architecture](../reports/brainstorm-261130-okx-auto-trade.md#architecture)

## Overview
Hourly scan cycle that funnels all USDT swaps through liquidity → regime → setup → filter → rank, emitting a `DecisionEvent` for every pass/reject with a machine reason code. Strategy code is **pure functions over candle arrays** so phase 4 backtests the exact same code.

## Key Insights
- Visualization is a by-product of this event stream, not a separate feature. Get the contract right here.
- Only closed candles (`confirm = "1"`) feed signals ⇒ no lookahead; identical in backtest.
- REST incremental fetch at cycle time (≈160 req/hour, ~11s under limiter) is simpler and more robust than 160 WS candle subscriptions. WS candles only for pairs shown live in UI / with open positions.
- Starting rules are hypotheses; thresholds live in one `strategy-config.ts` that the backtester sweeps.
- Use `bar=1H` and `bar=4H`. Verified live: 4H candles open at 00/04/08/12/16/20 UTC (`4Hutc` is NOT a valid bar, error 51000), so phase 4 can rebuild 4H from 1H with parity.
- Verified: 160 USDT live swaps (not ~250); tickers also list inverse `-USD-SWAP`, filter by `settleCcy=USDT`. Quote volume 24h = `vol24h × ctVal × last`.
- Indicators return full series; detectors evaluate at index `i` (`detect(series, i)`) so the backtester stays O(n) per pair.

## Requirements
- Functional: cycle runs at every 1H close + 10s (UTC); manual "scan now" trigger from API.
- Functional: per-cycle summary (stage in/pass counts, regime, top candidates) + per-pair events persisted and broadcast on topics `cycle`, `decision`.
- Functional: candidate snapshot contains everything AI and UI need: direction, setup type, entry/SL/TP, R:R, score breakdown, indicator values, human-readable facts list.
- Non-functional: cycle completes < 60s for ~250 instruments; one failing pair logs an `error` event and does not abort the cycle.

## Architecture
Stages and starting rules (all thresholds in `strategy-config.ts`):
| Stage | Rule | Example reject reasons |
|---|---|---|
| universe | SWAP, settleCcy USDT, state live, listed ≥30d | `NEW_LISTING`, `NOT_LIVE` |
| liquidity | 24h quote vol ≥ $20M, spread ≤ 0.05%, top 80 by vol | `LOW_VOLUME`, `WIDE_SPREAD` |
| regime (BTC 4H) | EMA50 vs EMA200 + slope, ATR% percentile → `bull` / `bear` / `chop` / `shock`; bull ⇒ longs only, bear ⇒ shorts only, chop/shock ⇒ no entries | `REGIME_CHOP`, `REGIME_SHOCK`, `AGAINST_REGIME` |
| setup | A) trend pullback: 4H EMA20>EMA50 & close>EMA50, 1H touch EMA20 (≤0.5 ATR) in last 3 bars, close back above EMA20, RSI(14) re-cross 45 (mirror for short). B) breakout: 1H close > Donchian(20), vol > 1.5× SMA20 vol, 4H aligned, ADX(4H) > 20 | `NO_SETUP` |
| filter | funding crowding (long & funding > +0.05%/8h), ATR%(1H) < 0.4%, overextended (> 3 ATR from EMA20), already in position, portfolio pre-check via `risk/portfolio-limits.ts` (created here, reused by phases 4 and 6) so AI is never called when no trade is possible | `FUNDING_CROWDED`, `LOW_VOLATILITY`, `OVEREXTENDED`, `HAS_POSITION`, `PORTFOLIO_FULL`, `TRADING_HALTED` |
| rank | score 0–100 = trend strength 25 + alignment 20 + volume 20 + structure/R:R 20 + funding/OI 15; pass ≥ 60, top 3 | `SCORE_LOW`, `NOT_TOP_N` |
Levels: SL A = swing extreme(10 bars) ∓ 0.2 ATR; SL B = entry ∓ 1.5 ATR; TP = 2R (A) / 2.5R (B).

Contract (`src/shared/decision-types.ts`):
```ts
type Stage = 'universe'|'liquidity'|'regime'|'setup'|'filter'|'rank'|'jev'|'llm'|'risk'|'execution'|'manage';
interface DecisionEvent { id: string; cycleId: string; env: 'demo'|'live'; ts: number; stage: Stage;
  instId: string | null; outcome: 'pass'|'reject'|'info'|'error'; reasonCode: string; reasonText: string;
  metrics: Record<string, number | string | boolean>; }
interface Candidate { instId; direction: 'long'|'short'; setup: 'trend_pullback'|'breakout';
  entry; stopLoss; takeProfit; rr; score; scoreBreakdown: Record<string, number>; facts: string[]; candleTs: number; }
interface CycleSummary { cycleId; env; startedAt; finishedAt; regime; stageCounts: Record<Stage, {in: number; pass: number}>; candidates: Candidate[]; }
```
Files:
```
src/shared/decision-types.ts
src/server/strategy/indicators.ts          ema, sma, rsi, atr, adx, donchian (pure)
src/server/strategy/market-regime.ts       classifyRegime(btc4h) → {regime, facts}
src/server/strategy/setup-detectors.ts     detectTrendPullback, detectBreakout → Candidate | null
src/server/strategy/signal-filters.ts      applyFilters(candidate, ctx) → reject reason | null
src/server/strategy/setup-scoring.ts       scoreCandidate → {score, breakdown}
src/server/strategy/strategy-config.ts     all thresholds, typed, default export
src/server/risk/portfolio-limits.ts        pure: max open positions, 1 per instrument, daily loss stop, DD halt (+ test)
src/server/market/universe-builder.ts      instruments + tickers → universe/liquidity events
src/server/market/candle-store.ts          in-memory per instId/bar (1H, 4H), seed (limit 300) + incremental (limit 3), confirmed only
src/server/engine/scan-cycle.ts            orchestrates stages, collects events, returns CycleSummary
src/server/engine/scan-scheduler.ts        hourly timer + manual trigger, prevents overlapping cycles
src/server/db/decision-event-store.ts      insert batch, query by cycle/instId, prune > 90d
src/server/api/decision-routes.ts          GET /api/cycles?limit, /api/cycles/:id, /api/events?instId&stage, /api/candles/:instId?bar
```

## Related Code Files
- Create: all files above + `indicators.test.ts`, `setup-detectors.test.ts`, `market-regime.test.ts`, `scan-cycle.test.ts`
- Modify: `src/server/db/database.ts` (migration: `decision_events`, `scan_cycles`), `src/server/main.ts` (start scheduler), `http-server.ts` (mount routes)

## Implementation Steps
1. Contract types first (unblocks phase 5 and 7 in parallel).
2. Indicators with tests against hand-checked values (fixture of 30 candles, compare to known EMA/RSI/ATR/ADX outputs computed once from a reference tool and pasted into the test).
3. Regime, detectors, filters, scoring — each returns facts strings (`"4H uptrend: EMA20 > EMA50 > EMA200"`) used by AI state and UI.
4. Candle store with seed/incremental; drop unconfirmed candles.
5. `scan-cycle.ts`: stage loop; every pair produces exactly one terminal event (pass to next stage or reject) so funnel counts reconcile.
6. Persist + broadcast; API routes.
7. Run on demo for 24h, eyeball reasons distribution.

## Todo List
- [ ] Contract types
- [ ] Indicators + tests
- [ ] Regime / setups / filters / scoring
- [ ] Candle store
- [ ] Scan cycle + scheduler
- [ ] Event store + routes
- [ ] 24h dry run

## Success Criteria
- [ ] Tests: indicators match fixtures; detector fixtures (known long pullback, known breakout, known non-setup) classify correctly; funnel invariant `stageCounts[n].pass === stageCounts[n+1].in`.
- [ ] Live cycle on demo < 60s, events visible via `/api/cycles/:id`.
- [ ] Every reject has a reasonCode from the enum (no free-text-only rejects).

## Risk Assessment
- Rules may have no edge → that is what phase 4 decides; keep rules in config, not code branches.
- Event volume (~6k rows/day) → indexed by `cycleId`, `(instId, ts)`; prune job.

## Security Considerations
- Read-only phase; API routes behind dashboard auth.

## Next Steps
Phase 4 (backtest) reuses `strategy/*`; phase 5 consumes `Candidate`; phase 7 renders events.

## Implementation Notes (2026-12-01)
- Done: strategy (indicators verified against an independent Wilder reference, regime, pullback/breakout detectors, filters, scoring), portfolio-limits, candle store, universe builder, scan cycle + scheduler + engine wiring, event store (+migrations 2-3), routes (`/api/cycles`, `/api/cycle?id=`, `/api/events`, `/api/candles`, `POST /api/scan-now`). Real run on OKX demo: 160 USDT swaps, ~2.7s per cycle.
- Review fixes (7/10): fixed trailing 300-bar window (EMA200 parity with backtest), contiguous-tail trimming, 4H staleness for BTC and pairs with one 20s retry, `CycleSummary.status` + `dataErrors`, funding normalised to per-8h and explicit `fundingUnknown`, OI baseline replaced hourly only, event paging cursor `(ts,id)` with zero-padded ids, index `(env, ts)`, `/api/candles` 8s cache, scheduler re-arm from target time.
- Design choices: regime stage rejects every liquid pair when BTC is chop/shock/unknown, so per-pair candles are not fetched in bad markets; a data failure on one pair is a `DATA_ERROR` reject, never a cycle abort; event retention is 30 days (plan said 90; ~12k rows/day).
- Liquidity default ($20M/24h) leaves ~17 of 154 pairs on the demo feed; it is one number in `strategy-config.ts` to tune after the backtest.

Hand-offs:
- Phase 4: evaluate each decision on the same trailing `WINDOW` (300) bars per series as live; backtest cannot reproduce funding/OI score terms, so exclude them (or score them 0) in backtests and say so in the report.
- Phase 5: dedupe on `(instId, candleTs)`; refuse to act on a cycle with `status != 'ok'` or a high `dataErrors`; recompute entry/R:R from the live price and round to `tickSz`.
- Phase 6: the scan only checks open positions; equity-based halts (`evaluateHalt`) must be enforced by the risk engine. Clear `CandleStore`/`ScanState` when switching env.
