---
title: "OKX Auto-Trade Bot with Decision Visualizer"
description: "Rule-based OKX USDT-swap scanner with Jev + LLM veto gates, hard risk engine, backtest gate, and a visual decision-funnel dashboard."
status: in-progress
priority: P1
effort: 14d
branch: ""
tags: [feature, backend, frontend, api, critical]
blockedBy: []
blocks: []
created: 2026-11-30
---

# OKX Auto-Trade Bot with Decision Visualizer

## Overview
Greenfield TypeScript app (Node server + React/Vite UI, one repo) running 24/7 on Coolify. Scans OKX USDT-margined perpetual swaps on 1H/4H, ranks setups with deterministic rules, filters with TypeSafe Jev (fast typed gate) then an LLM (veto/reduce only), sizes via a hard-coded risk engine and places orders with exchange-side SL/TP. Every pipeline stage emits a `DecisionEvent` that the dashboard renders as a live funnel. Demo/Live toggle only swaps hosts/headers/keys; all logic is shared.

Context: [Brainstorm report](../reports/brainstorm-261130-okx-auto-trade.md) · [API docs verification](./research/api-docs-verification.md)

## Phases

| Phase | Name | Status | Effort |
|-------|------|--------|--------|
| 1 | [Project Foundation](./phase-01-project-foundation.md) | Completed | 1d |
| 2 | [OKX Client & Demo Toggle](./phase-02-okx-client-and-demo-toggle.md) | Completed | 2d |
| 3 | [Scanner, Signals & Decision Events](./phase-03-scanner-signals-decision-events.md) | Completed | 2.5d |
| 4 | [Backtester & Go/No-Go Gate](./phase-04-backtester-and-gate.md) | Completed (1H and 4H both FAIL) | 2d |
| 5 | [AI Gate (Jev + LLM)](./phase-05-ai-gate-jev-and-llm.md) | Built, keys pending | 1.5d |
| 6 | [Risk Engine & Execution](./phase-06-risk-engine-and-execution.md) | Built, soak pending | 2.5d |
| 7 | [Visual Dashboard](./phase-07-visual-dashboard.md) | Pending | 2.5d |
| 8 | [XS Momentum Forward Test](./phase-08-xs-momentum-forward-test.md) | In progress (code built, review pending; arms 2026-12-03) | 2.5d + 14 months observation |

Order: 1 → 2 → 3 → {4, 5, 7 can start in parallel once 3's `DecisionEvent` contract is fixed; 5's shadow tracker waits for 4's fill simulator} → 6 (live mode blocked until 4's gate PASS) → 7 finishes after 6.

## Locked Decisions
- Approach A: rules decide, AI only approves / vetoes / halves size. AI errors ⇒ fail-closed (no trade).
- Swing 1H entry / 4H trend. USDT-margined SWAP, `net_mode`, isolated margin.
- Risk defaults: lever ≤3x, risk ≤1% equity/trade, ≤3 open positions (1 per instrument), daily loss ≥3% ⇒ halt for the UTC day, drawdown ≥10% from peak ⇒ halt until manual resume. SL always resting on the exchange.
- Full auto + Pause / Kill-switch + optional manual-confirm mode.
- Stack: Node 24 + TypeScript, `node:sqlite`, `ws`, React + Vite + Tailwind v4, lightweight-charts v5, Vitest. Docker on Coolify.
- Backtest gate must pass before any live order.

## Go-Live Checklist (after Phase 7)
1. Backtest gate report PASS (phase 4) on latest data.
2. ≥2 weeks demo run: no unhandled errors, reconcile clean after forced restarts, kill-switch tested.
3. Live API key: Trade permission only (no Withdraw), IP-bound to VPS.
4. Live with risk 0.25%/trade for first 30 trades, then review shadow-tracker stats before raising to 1%.

## Not In Scope
ML model, multi-exchange, multi-strategy portfolios, Telegram/notifications, hedge (long_short) mode, spot/options, `demo-adjust-balance`.

## Dependencies
- OKX demo + live API keys, TypeSafe API key, Anthropic API key.
- Coolify VPS with persistent volume for SQLite.
