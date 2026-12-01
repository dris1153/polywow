# System Architecture

Single repo, single Node 24 process (TypeScript run via `tsx`), React UI built by Vite into `dist/web` and served by the same process.

```
src/server/
  main.ts            boot: .env -> config -> sqlite -> http + ws hub
  config.ts          env validation (fails fast, reports all problems)
  dashboard-auth.ts  password check, HMAC-signed HttpOnly session cookie, login rate limit
  http-server.ts     node:http; /healthz, /api/login|logout|session, authenticated ApiRoute[], static UI
  static-files.ts    SPA static serving with path-traversal guard
  ui-socket-hub.ts   /ws (cookie-authenticated), broadcast(topic, data)
  db/database.ts     node:sqlite, append-only migrations via PRAGMA user_version
src/server/okx/     OKX REST/WS clients, env switch hub (phase 2)
src/server/strategy/ pure strategy: indicators, regime, setups, filters, scoring (reused by the backtester)
src/server/market/   candle store (300-bar trailing window), liquid universe
src/server/engine/   scan cycle, scheduler, engine wiring; every pair gets one DecisionEvent per stage
src/server/ai/       AI gate on ranked candidates: Jev screen (parallel) then LLM review (sequential); fail-closed, cached per signal candle, daily budget, shadow outcomes
src/server/execution/ risk-checked entries (post-only + exchange-side SL/TP), position manager/reconciler, kill switch, engine controller (EXECUTION=1, starts paused)
src/server/risk/     portfolio limits (pure)
src/server/backtest/ history sync, fill simulator, portfolio simulator, walk-forward, gate (live trading requires a passing report for the current config hash)
src/web/             React + Tailwind v4 dashboard: lib/ (api, socket, hooks, formatting), state/ (store), components/, pages/ (funnel, pair, positions, timeline, backtest); hash router, Lightweight Charts v5
src/shared/          types shared by server and web (added with the scanner phase)
```

Rules
- Demo vs live differ only in OKX REST header, WS host and API key set (see plan phase 2). Account-related tables carry an `env` column.
- All `/api/*` and `/ws` require the session cookie. New routes are registered via `ApiRoute[]`.
- Dev: `npm run dev` (server on :3150, Vite proxies `/api`, `/ws`). Prod: `npm run build && npm start`.

Plan: `plans/261130-2340-okx-auto-trade/plan.md`.
