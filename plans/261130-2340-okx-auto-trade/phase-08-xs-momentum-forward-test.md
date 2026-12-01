---
phase: 8
title: "Cross-Sectional Momentum Forward Test"
status: in-progress
priority: P1
effort: "2.5d build + 14 months observation"
dependencies: [2, 4]
---

# Phase 8: Cross-Sectional Momentum Forward Test

## Overview
Hypothesis 3 (weekly cross-sectional momentum) failed the pre-registered backtest gate but was the first non-negative result (Sharpe 1.13, +0.85%/wk, lower90 -0.04%). Backtests cannot tell us more: the sample is 100 weeks, one regime, and the universe was picked with hindsight. This phase runs the **frozen** rules on data that did not exist when they were fixed, and measures what a backtest cannot: execution cost, funding and demo/real differences.

It does **not** consume hypothesis 4: it is a holdout for hypothesis 3, and its verdict is binding. The SL-per-trade risk engine of phase 6 is not reused; this book has no stops, no Jev/LLM gate, no scanner.

## What a forward test can and cannot prove (be honest about this)
Weekly net return sd is 5.4%. Standard error of the mean after n weeks = 5.4% / sqrt(n):

| Weeks | SE of mean | Reading |
|-------|-----------|---------|
| 13 | 1.50% | cannot confirm any edge; only flags disasters and execution problems |
| 26 | 1.06% | can reject "mean <= 0" only if the result is clearly negative |
| 60 | 0.70% | the existing gate's minimum sample |
| ~109 | 0.52% | needed for lower90 > 0 if the true mean equals the backtest's 0.85%/wk |

If the true edge is half the backtest's, no practical horizon proves it. Therefore the test is mainly designed to **reject early** and to **validate execution**; acceptance is slow by nature.

## Assumptions (confirm before building)
1. Only the OKX **demo** account is used. The executor refuses `env=live` in code (see Track B).
2. Demo lists only 195 of 558 real SWAPs; **31 of the 53 cached pairs** are tradable on demo (checked 2026-12-01). The demo book therefore cannot equal the signal book.
3. Margin mode **cross**, gross exposure 1x equity (50% long, 50% short), per-leg leverage not raised. Reason: the backtest has no stop-outs, and isolated 3x would liquidate a short leg after about +33% in a week, a loss the model never sees. This deviates from the locked "isolated" decision, which exists for SL-per-trade strategies.
4. First forward rebalance: **Thu 2026-12-03 00:00 UTC** (weekly boundaries are epoch-aligned = Thursdays). The partial week 2026-11-26 .. 12-03 is discarded as buffer; everything from 2026-12-03 is out-of-sample.

## Two tracks

### Track A - signal ledger on real market data (the verdict)
Picks at time t depend only on candles up to t, so the existing `runXsMomentum` over data synced after the cutoff is already a valid point-in-time forward test. Needs almost no new code; the protection against self-deception is the pre-registration below plus the frozen `xsConfig` hash.
- Universe is **never pruned**: delisted pairs keep their candles (today's `history:sync` prunes to the current universe, which would silently re-introduce survivorship). New listings are added; point-in-time liquidity and 14d coverage decide eligibility.
- Computed on two universes: full real market (the verdict) and demo-listed only (comparator for Track B).
- Delisted-in-week legs: a missing exit price counts as flat in the model (biased). Report such events explicitly; do not hide them.

### Track B - demo executor (execution fidelity)
Weekly at boundary + about 1 min, on the demo-listed universe:
1. Rank with the **same pure function** as the backtest (extract `selectBook(pairs, t, cfg)` from `runXsMomentum`; the backtest then calls it too, so parity is structural).
2. Read demo equity (`totalEq`), contract specs (`ctVal`, `lotSz`, `minSz`), current positions.
3. Target per leg = equity x sidePct / k, converted to contracts and rounded to `lotSz`; below `minSz` = skipped and logged.
4. Orders: close dropped legs (`reduceOnly` market), open new legs (market). Held legs are not resized (mirrors the backtest cost model). Deterministic `clOrdId` (`xs<YYMMDD><idx>`) makes a restart idempotent: look the order up first, never resubmit.
5. Poll fills, record fill price/size/fee vs reference price (close of the bar ending at t), then reconcile positions against the target; any mismatch is logged and shown in the report.
6. A missed boundary (process down > 6h) is **not** traded late; it is recorded as a gap.
7. Weekly equity snapshot gives realized return including real funding and fees; compared to the model's return on the same universe.

Data model (migration 5, append-only): `xs_rebalances(id, env, boundary_ts, status, book_json, equity)`, `xs_fills(rebalance_id, inst_id, side, leg, ref_px, clord_id, fill_px, fill_sz, fee, status)`.

Scheduler: one in-process weekly timer in the server with startup catch-up (same pattern as `scan-scheduler`).

## Pre-registration (written 2026-12-01, before the first forward rebalance; never edited afterwards)
Frozen: `xsConfig` as in `xs-momentum.ts` (14d lookback, 7d hold, top/bottom 20% min 3 per side, 50% equity per side, liquidity >= $5M, costs 0.05% taker + 0.05% slippage, 0.10% under $50M). Any change = a new hypothesis.

Execution checks (Track B, weeks 1-4):
- E1. At least 95% of intended legs fill; all rebalances reconcile to target within lot rounding.
- E2. Realized cost per traded leg (fee + adverse slippage vs reference close) <= 2x the model (0.10% / 0.15%). Worse => the cost model is wrong and every backtest number is void; stop and re-evaluate.
- E3. No duplicate orders after a forced restart (tested once deliberately).

Edge checks (Track A, full-market universe, forward periods only):
- W13: informational report, no verdict.
- **W26: abandon if mean weekly net <= 0.** Record as a failed holdout; hypothesis 3 is closed.
- W52: informational; continue only if mean > 0.
- **W60 or later: `evaluateXsGate` unchanged** (Sharpe >= 1, lower90 > 0, DD <= 20%, >= 60% of 2-month windows profitable, median eligible >= 20) on forward periods. PASS is the first time this book may be discussed for live.

Live: a PASS does not unlock anything by itself. Live additionally needs a separate go decision, a gate record for this strategy type in `backtest-gate` (the current gate only understands the SL-based report), and starting size of 10% of intended. Until then the executor throws if `env !== 'demo'`.

## Related Code Files
- Modify: `src/server/backtest/xs-momentum.ts` (extract `selectBook`, behavior unchanged), `scripts/sync-history.ts` + `src/server/db/history-store.ts` (stop pruning; keep delisted), `scripts/run-xs-momentum.ts` (`--from`, `--universe demo|real`), `src/server/db/database.ts` (migration 5), `src/server/main.ts` (wire scheduler), `package.json`.
- Create: `src/server/xs/xs-executor.ts`, `src/server/xs/xs-sizing.ts` (contracts/lot rounding), `src/server/xs/xs-scheduler.ts`, `src/server/db/xs-store.ts`, `scripts/xs-report.ts` (`npm run xs:report`), tests beside each.

## Implementation Steps
1. Golden check: re-run `npm run backtest:xs`; keep the saved periods as the baseline.
2. Extract `selectBook`; unit tests pass and the re-run reproduces the baseline periods exactly.
3. History sync: keep delisted pairs, add new listings; `--from` and `--universe` in the report script. Run Track A once now as week 0 smoke test (no forward periods yet).
4. `xs-sizing` (pure): contracts from notional, rounding, min size; tested with real `ctVal/lotSz` samples (ARB ctVal 10, AAVE 0.1, ASTER lotSz 1).
5. Migration 5 + `xs-store`.
6. `xs-executor` with injected `OkxTradeApi`/account/market ports; tests with fakes cover: idempotent restart, partial fills, below-minSz skip, live refusal, reconcile mismatch. Then one real demo rehearsal with a tiny manual trigger before the first scheduled boundary.
7. `xs-scheduler` + catch-up rule (6h) + gap record.
8. `xs-report`: per week model vs realized, per-leg slippage, E1-E3 verdicts, W-checkpoint table with SE.
9. Review gate, then arm the scheduler before 2026-12-03 00:00 UTC.

## Success Criteria
- [ ] Re-run of the backtest after the refactor equals the baseline byte for byte on `periods`.
- [ ] First scheduled rebalance executes unattended and reconciles.
- [ ] Forced restart mid-rebalance creates no duplicate orders.
- [ ] `xs:report` prints E1-E3 and the checkpoint table from stored data only.
- [ ] Typecheck, lint and all tests pass; files under ~200 lines.

## Risk Assessment
- **Time**: needs ~14 months to be conclusive; the only quick outputs are execution validation and early rejection. Accept this up front or skip the phase.
- **Demo realism**: demo fills at simulated prices with no real book depth, so E2 can understate live slippage. Mitigation: treat E2 as necessary, not sufficient; add a sizing cap relative to 24h volume before live.
- **Demo universe**: 31 pairs gives about 6 per side, noisier than the 53-pair model; Track A runs the same universe as comparator.
- **Hindsight leak**: the largest risk is editing rules after seeing early weeks. Mitigation: pre-registration above, config hash printed in every report.
- **Funding**: not modelled in the backtest; the realized ledger will show its real size. A large drag is a legitimate failure reason.
- **Delisting/halts**: a leg that cannot be closed at the boundary stays open; the reconcile step surfaces it, handled manually in demo.

## Build log (2026-12-01, after approval)
Pre-registration above is unchanged. Facts and design changes found while building; none touches the frozen strategy rules.
- Golden check: `selectBook` extracted from `runXsMomentum`; the re-run reproduces the saved 100 periods exactly (also after the script refactors).
- `history:sync` no longer prunes (delisted pairs kept; cached pairs still listed keep syncing).
- **Pre-start observation (informational, not a new hypothesis):** the same frozen rules on the 31 demo-listed pairs only give mean -0.39%/wk, Sharpe -0.71, maxDD 48.7% (in-sample, 100 weeks). The 53-pair result therefore leans on pairs absent from demo (HYPE, TAO, ZEC, PUMP, WLD, ...), which fits the survivorship/hindsight-universe concern. The verdict still comes only from forward weeks on the full real market (Track A); the demo book is an execution comparator.
- Demo account facts from the rehearsal: `acctLv 2` (single-currency margin, net_mode), 3000 USDT plus ~170k of other coins that cannot margin USDT swaps. Sizing and the ledger denominator therefore use **USDT equity**, not `totalEq`.
- Demo quirks handled in code: market orders on thin instruments can rest `live` (cancelled when the 6h window closes), some instruments have prices unrelated to the real market (leg skipped when the demo price differs > 10% from the reference), `maxMktSz` (leg skipped), geo-restricted pairs (51155) and tiered position limits (51004) show up as failed legs and count against E1.
- State machine: unresolved earlier weeks are settled (and stale orders cancelled) before a new week is planned, so positions are never forgotten.
- Rehearsal (`npm run xs:rehearsal`, demo only, throw-away ledger, fake clock) proved open, reduce-only close, fees and reconcile mechanics against the real demo API. Its slippage numbers are meaningless (stale reference prices). It left one tiny short on `LIT-USDT-SWAP` (-589 contracts, about $0.65) that cannot be closed because the demo book has no liquidity; the executor treats it as a foreign position.
- Operating it: set `XS_FORWARD=1` (demo only). `npm run xs:report` prints the ledger, E1-E3 and the W26 check; `npm run backtest:xs -- --from 2026-12-03 [--universe demo]` is the Track A verdict.
- **Code review (2026-12-01) fixed before arming:** only instruments this test ever traded may be closed, so a failed close can no longer orphan a position (`managedInstruments`); same-side leftovers on target pairs are foreign, not adopted; a book is never planned from candles that do not reach the boundary (throws and retries until the 6h window ends, then `missed`); an open that flips a leg waits for the close; partial fills are kept when a resting order is cancelled; `filled` can never be downgraded; reconcile re-reads positions once; slippage is benchmarked against the demo price at planning time (migration 6 adds `venue_px`); fill rate counts skipped legs as intended; the live/demo guard sits in the exchange adapter too.
- **Open risks, deliberately not fixed:** (1) E1 may fail structurally on demo: some legs are rejected (51008 on XPL even with ample USDT, 51155 geo block, 51004 tiered limits) and market orders on thin demo books rest unfilled (BCH, LIT); the report lists every untraded leg with its reason. (2) `fundingFee` on positions is assumed cumulative since open with + = received; verify against the first full week before trusting the funding column. (3) Cross margin leverage is left at the demo default (not set explicitly).
- **Before 2026-12-03 00:00 UTC:** start the server with `XS_FORWARD=1` and `OKX_ENV=demo`; do not run `xs:rehearsal` during the Thursday window.

