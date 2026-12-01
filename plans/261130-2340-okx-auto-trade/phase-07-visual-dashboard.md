---
phase: 7
title: "Visual Dashboard"
status: in-progress
priority: P1
effort: "2.5d"
dependencies: [3, 4, 5, 6]  # can start on mock-free real data once phase 3 runs; pages for 4/5/6 added as they land
---

# Phase 7: Visual Dashboard

## Context Links
- [Brainstorm: UI](../reports/brainstorm-261130-okx-auto-trade.md#ui-gọn-thiên-visual)
- Lightweight Charts v5 (multi-pane, `createSeriesMarkers`): https://tradingview.github.io/lightweight-charts/docs/migrations/from-v4-to-v5

## Overview
React dashboard that answers "what is the bot doing right now and why" at a glance: live decision funnel, per-pair chart with signal markers and AI verdicts, positions/equity, event timeline, backtest + AI-value stats, and always-visible controls (Demo/Live, Pause, Kill).

## Key Insights
- One glance rule: the home page must show regime, last/next scan, funnel counts, and the 0–3 candidates with their final fate — no scrolling on 1440×900.
- Every reject is grouped by `reasonCode` with counts (e.g. `LOW_VOLUME ×142`) — that is the "why not chosen" view; per-pair detail is one click away.
- LIVE must be unmistakable: persistent red top border + badge; DEMO is calm blue/teal.
- No new state/router libraries: reducer + context, tiny hash router (5 pages).

## Requirements
- Functional pages:
  1. **Funnel (home)**: market status banner (regime + one-line verdict, e.g. "BTC chop — no entries"), next-scan countdown, horizontal funnel universe → liquidity → regime → setup → filter → rank → Jev → LLM → risk → execution with in/pass counts, animated while a cycle runs; click a stage ⇒ drawer listing rejects grouped by reason; candidate cards (direction, setup, score ring, Jev score/contradiction, LLM verdict + top reason, final outcome).
  2. **Pair detail** `#/pair/:instId`: candlestick + EMA20/50, volume pane, RSI pane (v5 panes); markers for past signals colored by fate (executed / AI-vetoed / risk-rejected); price lines entry/SL/TP; side panel with score breakdown bars, facts, Jev + LLM detail, this pair's decision timeline; live updates via WS candle for this pair.
  3. **Positions & PnL**: open positions (side, size, entry, mark, uPnL, R now, distance to SL/TP), equity curve, daily PnL vs −3% limit meter, closed trades table.
  4. **Timeline**: live event feed (last 500 in memory, older via API paging), filters stage/outcome/instId.
  5. **Backtest & AI**: gate badge PASS/FAIL + config hash, OOS metrics, OOS equity curve, per-fold table; AI value card (approved vs vetoed avg R, sample size).
- Header (all pages): env badge + switch (confirm dialog; disabled with tooltip reason when not allowed), engine state pill, Pause/Resume, Kill (dialog requires typing `KILL`), equity, connection dots (OKX public/private/business, Jev, LLM).
- Manual-confirm mode: candidate card shows Approve / Reject with countdown.
- Non-functional: dark theme default, one accent, semantic colors (long green, short red, veto amber, reject gray); `cursor: pointer` base rule (Tailwind v4 gotcha); keyboard-accessible dialogs; works ≥1024px wide.

## Architecture
```
src/web/
  main.tsx, app.tsx                     layout + hash router
  lib/api-client.ts                     fetch wrappers, 401 → login
  lib/server-socket.ts                  single WS, reconnect, topic dispatch
  lib/reason-labels.ts                  reasonCode → label + color
  state/dashboard-store.ts              context + reducer (cycle, events, engine, positions, equity, connections)
  pages/login-page.tsx, funnel-page.tsx, pair-detail-page.tsx, positions-page.tsx, timeline-page.tsx, backtest-ai-page.tsx
  components/header-bar.tsx, env-switch.tsx, kill-switch-dialog.tsx, engine-state-pill.tsx, connection-dots.tsx,
             market-status-banner.tsx, decision-funnel.tsx, stage-reject-drawer.tsx, reason-chip.tsx,
             candidate-card.tsx, score-breakdown-bars.tsx, ai-verdict-panel.tsx, pair-candle-chart.tsx,
             equity-curve-chart.tsx, positions-table.tsx, event-feed.tsx, daily-loss-meter.tsx
```
Data flow: page mount → REST snapshot → WS topics (`cycle`, `decision`, `engine`, `position`, `equity`, `candle:<instId>`, `connection`) patch the store.
Server additions: WS candle relay for subscribed pair (subscribe on demand, unsubscribe when no viewers), `connection` topic from OKX WS manager + AI client health.

## Related Code Files
- Create: files above
- Modify: `src/server/ui-socket-hub.ts` (topic subscriptions from client), `okx-ws-manager.ts` (on-demand candle relay), `src/web/styles.css`

## Implementation Steps
1. Load `frontend-design` and `dataviz` skills before building; define color tokens + typography once in `styles.css`.
2. Store + socket + api client + login page.
3. Header bar + controls wired to phase 6 endpoints.
4. Funnel page (highest value) on real phase 3 data.
5. Pair chart component (v5 panes, `createSeriesMarkers`, price lines) + detail page.
6. Positions/PnL, timeline, backtest/AI pages.
7. Visual QA with `chrome-devtools`/`agent-browser` screenshots at 1440 and 1024 widths in both DEMO and LIVE (live = read-only check with paused engine).

## Todo List
- [ ] Tokens + skills
- [ ] Store / socket / auth
- [ ] Header + controls
- [ ] Funnel page
- [ ] Pair chart + detail
- [ ] Positions, timeline, backtest/AI pages
- [ ] Visual QA screenshots

## Success Criteria
- [ ] `npm run typecheck` + `npm run build` clean; every file < 200 lines.
- [ ] Home answers in one screen: regime, last/next scan, funnel counts, candidates and their fate.
- [ ] Clicking any funnel stage shows grouped reasons whose counts sum to that stage's rejects.
- [ ] Kill/env switch require confirmation; LIVE banner visible on every page.
- [ ] Chart shows markers/price lines matching DB events for a sampled pair.

## Risk Assessment
- Event volume in browser → cap in-memory list, page older events from API.
- Chart re-render cost → update series incrementally (`series.update`) instead of `setData` on every tick.

## Security Considerations
- No secrets in the bundle; all data via authenticated API/WS; kill/env endpoints require confirm body.

## Next Steps
Go-Live Checklist in [plan.md](./plan.md).

## Build log (2026-12-01)
Five pages (funnel, pair detail, positions & PnL, timeline, backtest & AI), header with env badge/switch, engine pill, Pause/Resume, Kill (type KILL), equity and status dots. Checked in headless Chrome at 1440x900 and 1024x768 against the real server with a scratch database (seeded with one synthetic cycle for the candidate cards) and against a copy of the real database (backtest page). `npm run typecheck` and `npm run build` are clean; every file is under 200 lines.
- Deviations: no WebSocket topics beyond the existing `cycle` and `decision` ones; engine state, positions, equity and status are polled over REST (4-30 s); candles for the pair chart are polled every 10 s and patched incrementally; connection dots are WS feed, OKX clock sync age and AI keys (not per-channel OKX sockets); no OOS equity curve on the backtest page (the report stores no trade list), per-fold returns are shown instead; read-only routes (`/api/engine`, `/api/positions`, `/api/trades`, `/api/equity`) now exist even when EXECUTION=0, plus new `/api/status`.
- Not checked: LIVE styling (red top border, badge) was not rendered; manual-confirm Approve/Reject buttons were not exercised against a real awaiting candidate; no component tests.
