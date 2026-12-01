---
phase: 4
title: "Backtester & Go/No-Go Gate"
status: completed
priority: P1
effort: "2d"
dependencies: [3]
---

# Phase 4: Backtester & Go/No-Go Gate

## Context Links
- [Brainstorm: assumptions challenged](../reports/brainstorm-261130-okx-auto-trade.md#assumptions-bị-thách-thức)
- Backtest fragility (frictions, reused eval windows): https://arxiv.org/abs/2512.22476v1

## Overview
Replay OKX history through the **same** `strategy/*` code, with fees, slippage, funding and portfolio limits, using walk-forward validation. Produces a PASS/FAIL gate that the engine enforces before LIVE mode is allowed.

## Key Insights
- Demo trading proves plumbing, not edge. Only out-of-sample, after-cost results count.
- Measure in R (risk units) + portfolio rules; contract rounding is second-order and handled live by the sizer.
- Fetch only 1H history; build 4H by aggregating UTC-aligned 1H bars. Live uses `bar=4H`, which opens on UTC 4h boundaries (verified; `4Hutc` is not a valid bar), so both match.
- Small parameter grid + walk-forward + reporting "default params" result alongside "tuned" result keeps overfitting visible.
- Known bias: delisted instruments are not in `/public/instruments` ⇒ survivorship bias (optimistic). State it in the report.

## Requirements
- Functional: `npm run history:sync -- --months 24` caches 1H candles + funding history for current liquid universe into SQLite (resumable).
- Functional: `npm run backtest -- --walk-forward` prints summary + writes report (DB row + JSON in `data/backtests/`).
- Functional: gate result `{status: PASS|FAIL, configHash, metrics, reasons[]}`; engine refuses `OKX_ENV=live` start/switch unless latest gate PASS for current `strategy-config` hash.
- Non-functional: full 24-month walk-forward over ~80 pairs completes < 10 min (indicators precomputed once per pair; detectors evaluate by index).

## Architecture
```
src/server/backtest/history-sync.ts         paged history-candles (limit 100) + funding-rate-history → cache
src/server/db/candle-cache-store.ts         candles(instId, bar, ts PK), funding(instId, ts)
src/server/backtest/fill-simulator.ts       entry/exit fills, fees, slippage, funding
src/server/backtest/backtest-runner.ts      chronological multi-pair replay, calls strategy + portfolio-limits
src/server/backtest/walk-forward.ts         rolling train 6m / test 2m, step 2m; grid search on train
src/server/backtest/performance-metrics.ts  expectancy R, PF, win rate, max DD, Sharpe (daily), trades/month
src/server/backtest/backtest-gate.ts        thresholds, configHash(sha256 of strategy-config), persist
scripts/sync-history.ts, scripts/run-backtest.ts
src/server/api/backtest-routes.ts           GET /api/backtests, /api/backtests/:id, /api/gate
```
Fill model (conservative defaults, configurable):
- Signal at close of bar t. Entry = post_only limit at signal entry price, valid 2 bars; filled only if price trades through it (long: low < entry). Unfilled ⇒ `ENTRY_EXPIRED`.
- Fees: maker 0.02% entry; exits taker 0.05% (attached TP/SL use market `-1`). Slippage on exits 5 bps (10 bps if 24h vol < $50M).
- Same-bar SL and TP touch ⇒ assume SL. Breakeven move at +1R and time stop (48 bars) mirror phase 6 manager.
- Funding: actual history when cached, else charge 0.01%/8h as cost regardless of side.
Grid (≤54 combos): score threshold {55, 60, 70} × TP R {2, 2.5, 3} × regime filter {strict, off} × setups {A, B, A+B}.
Gate defaults: OOS trades ≥ 100, expectancy ≥ +0.10R after costs, profit factor ≥ 1.2, max DD ≤ 20% at 1% risk, ≥ 60% of OOS folds profitable.

## Related Code Files
- Create: files above + `fill-simulator.test.ts`, `performance-metrics.test.ts`, `walk-forward.test.ts`
- Reuse: `src/server/risk/portfolio-limits.ts` (phase 3)
- Modify: `database.ts` (migrations: candle cache, funding cache, backtest_reports), `strategy/indicators.ts` if any function is not series-based, `package.json` scripts

## Implementation Steps
1. Wire `portfolio-limits.ts` (from phase 3) into the runner; R-based equity for daily stop / DD halt.
2. History sync with resume (start from max cached ts), limiter-aware; 4H aggregation helper with test (UTC boundaries).
3. Fill simulator + tests: long/short SL hit, TP hit, both-same-bar ⇒ SL, entry not filled, fees math.
4. Runner: merge bars across pairs by timestamp; regime from BTC series; apply portfolio limits; record trades with R.
5. Metrics + tests on a hand-built trade list.
6. Walk-forward + grid; report: tuned OOS, default-params OOS, per-fold table, per-setup and per-regime breakdown, survivorship note.
7. Gate + engine enforcement hook (function `assertLiveAllowed()` used by phase 6 env switch and boot).
8. Run on 24 months; record result in report. If FAIL: iterate rules in `strategy-config`/detectors (log each attempt count in report to make multiple-testing visible).

## Todo List
- [ ] History sync + 4H aggregation
- [ ] Fill simulator
- [ ] Runner + metrics
- [ ] Walk-forward + report
- [ ] Gate + live enforcement
- [ ] First full run documented

## Success Criteria
- [ ] All unit tests pass; `npm run typecheck` clean.
- [ ] Report reproducible: same cache + config ⇒ identical metrics.
- [ ] `OKX_ENV=live` boot with FAIL/missing gate ⇒ engine stays paused with visible reason.
- [ ] Decision recorded: PASS → continue to live checklist; FAIL → stay demo, revise rules (no live).

## Risk Assessment
- No edge found → expected possible outcome; the gate prevents losing real money. Do not loosen gate to pass.
- Overfitting via repeated iterations → count iterations in report, keep grid small, final check on the most recent untouched 2 months.
- History depth limits (funding history short) → fallback cost assumption documented.

## Security Considerations
- Public market data only; reports behind dashboard auth.

## Next Steps
Phase 5 adds AI evaluation via shadow tracking (backtest cannot include LLM cheaply); phase 7 shows reports.

## Implementation Notes (2026-12-01)
- Done: history cache (`history_candles`, `history_funding`) + resumable `npm run history:sync`, fill simulator (limit/market entry, stop-wins-ties, gap exits, breakeven, time stop, fees/slippage/funding), signal generator, portfolio simulator (same filter/score/rank/portfolio pipeline as live), metrics, walk-forward (6m train / 2m test, 54-combo grid), gate + report store, `npm run backtest`, routes `/api/backtests`, `/api/backtest?id=`, `/api/gate`.
- **First result (report #1 and #2): FAIL, every fold negative.** Crypto-only, 9 pairs, 23 months: default params out-of-sample expectancy -0.25R after costs (gross -0.13R), profit factor 0.57, win rate 19%. Tuned params did no better (-0.30R). Both setups lose gross; longs and shorts lose gross. Diagnostics (scratch, not committed): market vs limit entry, with/without breakeven, zero costs, regime off, other reward multiples and a fade variant all stay negative; a random-entry baseline in the same simulator is near break-even, so the simulator is not the cause.
- Review (7/10; backtester trustworthy, 8/10): no lookahead found (226,800 truncation checks), no bug that flips the sign. Fixed: live gate is now enforced in code (`OkxClientHub` refuses live without a passing report, re-checked before every live entry order; cancels never gated; boot fails in live mode without PASS), `configHash` now covers thresholds, walk-forward options and a code version (bump `BACKTEST_CODE_VERSION` on logic changes), report age measured by data end, gate needs >=4 folds, >=10 pairs and a positive 90% lower bound on expectancy, funding uses cached settlement timestamps (intervals vary), funding paged (OKX keeps ~1 month), history sync heals/flags gaps, universe restricted to crypto (instCategory 1; stock/commodity perps removed from live scanner too).
- Known limits: survivorship bias; funding/OI score terms count as 0; funding history ~1 month so older periods use a fixed cost; gate defaults were designed with the data in view (no untouched holdout); only ~9-10 crypto pairs clear the live $20M liquidity floor.
- Decision recorded per plan: FAIL -> stay on demo, no live. Revising rules counts as a new attempt (`attempt` is stored in each report).

## Research log (pre-registered; at most 4 hypotheses, each run once)
- Attempt 1-2 (1H signals, 4H trend, BTC 4H regime): FAIL, expectancy -0.25R. Attempt 2 only added review fixes (crypto-only, funding timestamps), not new rules.
- **Attempt 3 (written before running): 4H signals, 1D trend series, BTC 4H regime.** Same detectors, filters, score and grid; the numeric lookbacks stay in BARS (so they cover 4x more time). Only holding rules change: time stop 18 bars (3 days). Entry valid 2 bars, breakeven at 1R, limit entry, costs unchanged. No parameter edits after seeing results; if it FAILS the variant is dropped, not tweaked.
- **Attempt 3 result: FAIL.** 8 folds, 9 pairs, 101 OOS trades: expectancy -0.205R (gross -0.13R short / -0.29R long), profit factor 0.61, 2 of 8 folds slightly positive (n=9 and n=30, within noise), lower 90% bound -0.39R. Costs are negligible at 4H (<=0.03R), so the loss is pure gross edge, the same pattern as 1H: both setups lose before costs. Variant dropped, not tweaked.
- Hypotheses used: 2 of 4 (1H, 4H). Remaining candidates: funding/OI as the primary signal; cross-sectional momentum ranking across pairs; lower liquidity floor for a bigger universe (more statistical power). Each must be pre-registered here before it runs.
- Pattern across attempts: trend-pullback and breakout entries on liquid crypto perps are anti-predictive or noise in 2025-26 (a mostly bearish/choppy sample). Do not read the two slightly positive folds as signal.


- **Universe expansion (written before running; not a new hypothesis):** liquidity floor lowered from $20M to $5M 24h quote volume (`strategy-config.ts`, also affects the live scanner). Rules unchanged; re-run 1H and 4H defaults on the larger universe for statistical power only. Results are reported as-is; no rule changes follow from them.
- **Universe expansion result (reports #4, #5; 53 real-market crypto pairs, rules unchanged): still FAIL.** 1H: 769 OOS trades, expectancy -0.151R, PF 0.75, lower 90% bound -0.225R, 1/8 folds profitable. 4H: 270 trades, -0.133R, PF 0.75. Gross edge is about zero (1H longs -0.008R, shorts -0.159R); costs push it negative. Lesson: demo market endpoints list only a subset of instruments, so the history sync now always reads the real market (earlier universes of 9-17 pairs were demo-limited).
- **Attempt 4 / hypothesis 3 of 4 (written before running): weekly cross-sectional momentum, long winners / short losers.** Rebalance every 7 days at 00:00 UTC (multiples of 7d since epoch). Signal = return over the previous 14 days. Point-in-time eligibility: full 14d of 1H data and trailing 14d average daily quote volume >= $5M; flat if fewer than 10 eligible. Long top 20% and short bottom 20% (at least 3 per side), equal weight, 50% of equity per side (gross 1.0, net 0), held to the next rebalance, unchanged names carry over. Execution: market at the close of the rebalance bar, cost 0.05% taker + 0.05% slippage (0.10% if trailing volume < $50M) on every executed entry/exit; funding assumed +0.01% per 8h (longs pay, shorts receive; realized funding not used). No stops, no grid, no tuning. Judged by: >= 60 periods, annualized Sharpe >= 1.0, 90% lower bound of mean weekly net return > 0, max drawdown <= 20%, >= 60% of eight 2-month windows profitable, median eligible pairs >= 20. If it fails, it is dropped; the opposite sign (reversal) would be hypothesis 4, not a tweak.
- **Attempt 4 / hypothesis 3 result: FAIL on the pre-registered gate, but the first non-negative result.** 53 pairs, 100 weekly periods (2024-12 .. 2026-11): mean net +0.85%/week (sd 5.4%), annualized Sharpe 1.13, total +104%, max drawdown 27.4%, hit rate 50%, cost 0.13%/week. Both legs earn gross (long +0.48%/wk, short +0.51%/wk). It fails because the 90% lower bound of the mean is -0.04% (not distinguishable from zero), drawdown exceeds 20%, and only 5 of 11 two-month windows are profitable; most of the gain comes from four windows (+19%, +20%, +24%, +30%) while the rest hover around -2..-11%. Dropped under the pre-registration (no tweaking).
- Caveats that cut both ways: survivorship (universe chosen by today's volume; delisted losers missing, which understates the short leg and flatters the long leg), no funding model, 23 months only, one market regime. Hypotheses used: 3 of 4.

