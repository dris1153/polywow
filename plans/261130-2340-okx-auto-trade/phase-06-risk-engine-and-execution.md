---
phase: 6
title: "Risk Engine & Execution"
status: in-progress
priority: P1
effort: "2.5d"
dependencies: [2, 3, 4, 5]
---

# Phase 6: Risk Engine & Execution

## Context Links
- [API docs verification → Trading](./research/api-docs-verification.md#trading)
- [plan.md → Locked Decisions / Go-Live Checklist](./plan.md)

## Overview
Turn approved candidates into exchange orders safely: hard-coded sizing and limits, post-only entries with exchange-side SL/TP, position management, restart-safe reconciliation, and the engine controller (Pause / Resume / Kill / manual-confirm / Demo↔Live switch).

## Key Insights
- Safety lives on the exchange: SL is attached to the entry order (`attachAlgoOrds`, `slTriggerPxType: "mark"`, `slOrdPx: "-1"`); bot downtime must never leave a naked position.
- Never auto-retry order POSTs. Deterministic `clOrdId` + reconcile = idempotency.
- Execution mirrors the backtest fill model (post-only at entry, valid 2 bars, no chasing, BE at +1R, 48-bar time stop) so live results are comparable to phase 4.
- "Leverage ≤3x" enforced twice: exchange `lever=3` isolated per instrument, and account-level total notional ≤ 3× equity.

## Requirements
- Functional sizing (equity = USDT account equity, NOT `totalEq`; demo `totalEq` includes many other currencies): `contracts = floor(equity × 1% × sizeMult / (|entry − SL| × ctVal) / lotSz) × lotSz`; reject `SIZE_BELOW_MIN` if < `minSz`; per-position notional ≤ 1× equity; total notional ≤ 3× equity; margin (notional/3) ≤ 90% of USDT `availBal` else `INSUFFICIENT_MARGIN`.
- Functional limits (via `portfolio-limits.ts`): ≤3 positions, 1 per instrument, daily loss ≥3% of UTC-day start equity ⇒ halt until next UTC day; drawdown ≥10% from peak ⇒ halt until manual resume.
- Functional boot checks: `posMode == net_mode` (set it only if no positions/orders, else refuse to start with reason); live mode requires `assertLiveAllowed()` (phase 4 gate).
- Functional controller states: `stopped | running | paused | halted(reason) | awaiting_confirm`. Commands: pause (no new entries, manage existing), resume, kill (cancel all pending orders + algos, close all positions market, halt), switch env (only when paused, no in-flight orders; rebuilds OKX clients), manual-confirm toggle (candidates wait ≤15 min for UI approve/reject ⇒ `CONFIRM_TIMEOUT`).
- Functional events on stages `risk`, `execution`, `manage` (sized, rejected, placed, filled, expired, BE moved, time stop, SL/TP hit, reconciled).
- Non-functional: reconcile at boot and every 5 min; equity snapshot every 5 min (env-tagged) for the equity curve.

## Architecture
```
src/server/risk/position-sizer.ts        pure sizing + caps
src/server/risk/risk-engine.ts           portfolio-limits + sizer + liq-vs-SL sanity → RiskDecision
src/server/account/account-state.ts      balance/positions from REST at boot + WS account/positions updates; day-start & peak equity
src/server/execution/client-order-id.ts  deterministic ≤32 alnum id from env+instId+candleTs+side
src/server/execution/order-executor.ts   set-leverage (cached), place post_only + attachAlgoOrds, expire after 2 bars
src/server/execution/position-manager.ts BE move at +1R (amend-algos), 48-bar time stop (close-position)
src/server/execution/reconciler.ts       match exchange positions/orders/algos ↔ local trades; fix missing SL; adopt external positions
src/server/execution/kill-switch.ts      cancel-all + close-all + halt
src/server/engine/engine-controller.ts   state machine, commands, env switch, manual confirm queue
src/server/db/trade-store.ts             trades, equity_snapshots, engine_state (all env-tagged)
src/server/api/engine-routes.ts          POST /api/engine/{pause,resume,kill,env,confirm-mode}, POST /api/candidates/:id/{approve,reject}, GET /api/positions, /api/trades, /api/equity
scripts/demo-order-roundtrip.ts          demo-only real API check (refuses when env=live)
```
Missing-SL fix in reconciler: place SL algo at entry ∓ distance equal to 1% equity loss; emit `SL_MISSING_FIXED` (critical event, red in UI).

## Related Code Files
- Create: files above + tests `position-sizer.test.ts`, `risk-engine.test.ts`, `client-order-id.test.ts`, `engine-controller.test.ts`, `reconciler.test.ts` (fixtures = real demo API responses captured by the roundtrip script)
- Modify: `engine/scan-cycle.ts` (risk + execution after AI), `database.ts` (migrations), `main.ts` (controller boot), `okx-trade-api.ts` (attachAlgoOrds types)

## Implementation Steps
1. Re-verify ⚠️ `attachAlgoOrds`, `order-algo`, `amend-algos`, `close-position`, `positions-history`, partial-fill behaviour of attached TP/SL in docs.
2. Sizer + risk engine (pure) with tests: lotSz rounding, minSz reject, caps, sizeMult 0.5, short side.
3. `client-order-id.ts` + test (stable, ≤32, alnum, differs by env).
4. `demo-order-roundtrip.ts`: on BTC-USDT-SWAP demo — post_only far from market with SL/TP → verify → cancel; tiny market open with attached SL → verify algo exists → amend SL → close-position. Save responses as fixtures.
5. Account state + executor + manager.
6. Reconciler (boot + interval) + kill switch.
7. Engine controller + routes; kill requires body `{confirm: "KILL"}`.
8. Demo soak: run ≥2 weeks; restart container mid-position at least 3 times; trigger kill once; confirm daily-stop path by temporarily setting threshold tiny on demo.

## Todo List
- [ ] Verify ⚠️ trading endpoints
- [ ] Sizer + risk engine + tests
- [ ] clOrdId
- [ ] Demo roundtrip script + fixtures
- [ ] Account state, executor, manager
- [ ] Reconciler + kill switch
- [ ] Controller + API
- [ ] 2-week demo soak

## Success Criteria
- [ ] All tests pass; typecheck clean.
- [ ] Roundtrip script passes on demo; refuses on live.
- [ ] After forced restarts: no duplicate orders, every open position has an SL algo on the exchange.
- [ ] Kill closes everything within 10s on demo.
- [ ] Switch to live blocked when gate FAIL or engine not paused (visible reason).

## Risk Assessment
- Partial fills / post-only rejects → treat as expired/missed (no chasing); reconcile size from exchange `pos`.
- Exchange outage during kill → kill retries close every 5s until positions = 0, shows status.
- Clock skew → server time offset from phase 2.

## Security Considerations
- Control endpoints behind auth + SameSite cookie (CSRF-safe); kill/env switch require explicit confirm body.
- Live key: Trade only, no Withdraw, IP-bound (go-live checklist).

## Next Steps
Phase 7 surfaces controls, positions, equity.

## Build log (2026-12-01)
Built, unit-tested (312 tests pass) and run end to end on the real demo API (`npm run demo:roundtrip`): resting post-only entry expires and is cancelled, market fill becomes an open trade, the attached stop shows up as an `oco` algo, break-even amends it, a deleted stop is placed again, kill closes everything, realized PnL is read from positions-history. Real responses are saved in `src/server/execution/fixtures/` and used by tests.
- Isolation decision (user, 2026-12-01): the engine is OFF by default (`EXECUTION=1` turns it on), refuses to start together with `XS_FORWARD=1` on the same demo account (config error), starts PAUSED, and only ever touches trades it opened itself (no adoption of foreign positions; kill/reconcile ignore the momentum book). The 2-week soak waits for the forward test to end or a second demo account.
- Deviations: engine states are `running | paused | halted` (the confirm queue is separate, in memory, 15 min TTL); no WebSocket account feed (60s REST tick is enough); no adoption of external positions; the missing-stop repair re-places the trade's own stop/target (not a 1%-equity distance) and flattens when that fails; routes use `POST /api/candidates/approve|reject` with `{id}` instead of `:id` paths.
- Not verified yet: attached TP/SL size after a PARTIAL fill; container restarts mid-position (only unit tested); the HTTP routes themselves (no route test); live (blocked by the phase 4 gate, as intended).
