---
phase: 3
title: "Pair dossier and why-trace"
status: pending
priority: P2
effort: "1d"
dependencies: [2]
---

# Phase 3: Pair dossier and why-trace

## Overview
The right-hand detail pane: for the selected pair and cycle, a vertical why-trace (each funnel check with the real value against its threshold), the candle chart with signal markers and entry/stop/target lines, the AI verdicts and the pair's decision history. Includes the one small backend change.

## Requirements
- Functional:
  - Why-trace: one row per stage the pair entered (universe, liquidity, regime, setup, filter, rank, Jev, LLM, risk, orders): status icon, label, value vs threshold bar when numeric (e.g. volume $4.1M vs min $5M), reason text otherwise; the first failing row is highlighted as "stopped here".
  - Chart: reuse `pair-chart` (EMA20/50, volume, RSI, markers coloured by fate, price lines), with the selected cycle's signal candle highlighted.
  - AI block (Jev score/contradiction, LLM verdict, key risk, cost) and the pair's recent decisions list.
  - Deep link `#/pair/ETH-USDT-SWAP?cycle=ID` opens the workspace with the dossier open.
- Non-functional: dossier opens in under 150 ms from cached cycle events; chart polling unchanged (10 s).

## Architecture
- Backend (only change in the whole plan): add `threshold` (and `unit` where useful) to event `metrics` for liquidity (`LOW_VOLUME`, `WIDE_SPREAD`, `NOT_TOP_VOLUME`), filters (`LOW_VOLATILITY`, `OVEREXTENDED`, `BAD_RISK_DISTANCE`, `FUNDING_CROWDED`), universe (`NEW_LISTING`), rank (`SCORE_LOW`). Files: `src/server/market/universe-builder.ts`, `src/server/strategy/signal-filters.ts`, `src/server/engine/scan-cycle.ts` (rank). Event shape stays JSON-compatible; old stored events simply lack `threshold`.
- `lib/trace.ts`: builds ordered trace steps from the selected cycle's events for one instrument; numeric rows only when both `metrics.value`-like number and `threshold` exist, else text fallback from `reasonText`.
- Components: `components/dossier/{dossier-pane,why-trace,trace-row,dossier-header}.tsx`; reuse `ai-verdict-panel`, `score-breakdown-bars`, `event-feed`, `pair-chart`.

## Related Code Files
- Create: `src/web/lib/trace.ts`, `src/web/lib/trace.test.ts`, `src/web/components/dossier/*`
- Modify: the three server files above plus their tests (assert thresholds present), `src/web/pages/workspace-page.tsx`, `src/web/components/pair-chart.tsx` (highlight a candle), `src/web/lib/types.ts`
- Delete: `src/web/pages/pair-page.tsx` after parity

## Implementation Steps
1. Server: add `threshold` to the metrics listed; extend existing unit tests; run full suite; do not restart the user's server without asking.
2. `lib/trace.ts` + tests using events captured from a real scan cycle in the scratch DB.
3. Why-trace UI with value-vs-threshold bars and "stopped here".
4. Compose the dossier pane (header, trace, chart, AI, history); keyboard: up/down in the list moves selection, Esc closes.
5. Deep links and cycle highlighting on the chart.
6. Screenshots of: a pair rejected by volume, one by a filter, one vetoed by the LLM, one with an order placed (scratch seed is acceptable for the last two, flagged as seed).

## Success Criteria
- [ ] For a sampled pair, every trace row matches the DB events of that cycle (value, threshold, outcome).
- [ ] Pairs from before the backend change still render (text fallback), no crash.
- [ ] `#/pair/X?cycle=ID` reload restores the same view.
- [ ] Server tests, typecheck, build clean.

## Risk Assessment
- Metrics inconsistency across stages: define `threshold` per reason code in one table and test it.
- Old events lack thresholds: fallback path is part of the success criteria.
- Chart height inside a split pane: use a ResizeObserver-backed `autoSize` and test at 1024px.
