---
phase: 1
title: "Project Foundation"
status: completed
priority: P1
effort: "1d"
dependencies: []
---

# Phase 1: Project Foundation

## Context Links
- [plan.md](./plan.md) · [Brainstorm](../reports/brainstorm-261130-okx-auto-trade.md)

## Overview
Single-repo TypeScript skeleton: Node server + React/Vite web, shared types, SQLite, config validation, dashboard auth, server→UI WebSocket hub, Dockerfile. Nothing trades yet.

## Key Insights
- Node 24 ships `node:sqlite` (sync API) → no native `better-sqlite3` build on Windows/Docker. Pin Node 24 in Docker and `engines`.
- Dashboard controls a real-money account on a public VPS ⇒ auth is not optional, it lands in phase 1.
- One `package.json` (no monorepo tooling): `tsx` runs server, Vite builds web into `dist/web`, server serves it.

## Requirements
- Functional: `npm run dev` starts server (tsx watch) + Vite dev server with proxy; `npm run build && npm start` serves built UI from the Node server; `/healthz` returns 200.
- Functional: login with `DASHBOARD_PASSWORD` → HttpOnly, SameSite=Strict signed cookie; all `/api/*` and `/ws` require it.
- Non-functional: config validated at boot (missing/invalid env ⇒ process exits with clear message). Secrets never logged.

## Architecture
```
src/
  shared/        types shared by server + web (DecisionEvent etc., defined in phase 3)
  server/
    main.ts             boot: config → db → http → ws hub → engine (later)
    config.ts           env parsing/validation (hand-written, no zod)
    http-server.ts      node:http router: /healthz, /api/*, static dist/web
    dashboard-auth.ts   password check (timingSafeEqual), HMAC-signed session cookie
    ui-socket-hub.ts    `ws` server on /ws, broadcast(topic, payload), auth on upgrade
    db/database.ts      node:sqlite open + migrations (array of SQL strings, user_version)
  web/                  Vite React app (phase 7 fills it)
```
- Env (`.env.example`): `OKX_ENV=demo|live`, `OKX_REST_HOST`, `OKX_LIVE_API_KEY/SECRET/PASSPHRASE`, `OKX_DEMO_API_KEY/SECRET/PASSPHRASE`, `TYPESAFE_API_KEY`, `ANTHROPIC_API_KEY`, `DASHBOARD_PASSWORD`, `SESSION_SECRET`, `DATA_DIR`, `PORT`.
- Every table that stores account-related data has an `env TEXT NOT NULL` column (`demo|live`) so the two never mix.

## Related Code Files
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `Dockerfile`, `.dockerignore`, `.gitignore`, `.env.example`, `index.html`
- Create: `src/server/main.ts`, `config.ts`, `http-server.ts`, `dashboard-auth.ts`, `ui-socket-hub.ts`, `db/database.ts`
- Create: `src/web/main.tsx`, `src/web/app.tsx`, `src/web/styles.css` (Tailwind v4 + cursor base rule from dev rules)
- Create: `docs/system-architecture.md`, `docs/code-standards.md`, `docs/development-roadmap.md` (short, from this plan)

## Implementation Steps
1. `git init`; `.gitignore` covers `.env*` (except `.env.example`), `data/`, `dist/`, `node_modules/`.
2. Deps: `ws`, `react`, `react-dom`, `lightweight-charts@5`, `@anthropic-ai/sdk`. Dev: `typescript`, `tsx`, `vite`, `@vitejs/plugin-react`, `tailwindcss@4`, `@tailwindcss/vite`, `vitest`, `@types/ws`, `@types/react*`, `concurrently`.
3. `config.ts`: read env, validate enums/required keys for the selected `OKX_ENV`, export frozen object.
4. `database.ts`: open `${DATA_DIR}/polywow.db`, `PRAGMA journal_mode=WAL`, run migrations by `user_version`.
5. `dashboard-auth.ts`: `POST /api/login` (rate-limit 5/min/IP in memory), cookie = `base64(payload).hmac`, 7-day expiry; `POST /api/logout`.
6. `ui-socket-hub.ts`: verify cookie on HTTP upgrade, `broadcast(topic, data)` JSON `{topic, data, ts}`.
7. Dockerfile: `node:24-slim`, `npm ci`, `npm run build`, `VOLUME /data`, `CMD node --enable-source-maps dist/server/main.js` (build server with `tsc`).
8. Scripts: `dev`, `build`, `start`, `typecheck` (`tsc --noEmit`), `test` (`vitest run`).
9. Write the 3 short docs files.

## Todo List
- [ ] Repo + tooling + scripts
- [ ] Config validation
- [ ] SQLite + migrations
- [ ] Dashboard auth + UI socket hub
- [ ] Dockerfile builds and runs locally
- [ ] docs/ skeleton

## Success Criteria
- [ ] `npm run typecheck` and `npm test` pass (tests: cookie sign/verify + tamper rejection, config validation errors).
- [ ] `docker build` + run → `/healthz` 200, `/api/*` 401 without cookie, 200 after login.
- [ ] Unauthenticated `/ws` upgrade rejected.

## Risk Assessment
- `node:sqlite` API still marked experimental in some 24.x builds → wrap in `database.ts` only; swapping to `better-sqlite3` touches one file.

## Security Considerations
- Constant-time password compare, signed cookie, SameSite=Strict, `Secure` when behind HTTPS (Coolify/Traefik).
- Never log env values; `.env` never committed.

## Next Steps
Phase 2 (OKX client) builds on `config.ts`.

## Implementation Notes (2026-12-01)
- Deviations: server runs via `node --import tsx` (no `tsc` server build; `tsx` is a runtime dep); `@anthropic-ai/sdk` and `lightweight-charts` deferred to phases 5/7; `src/shared/` created in phase 3.
- Added after code review: `TRUST_PROXY` (default false), same-origin check on non-GET `/api/*` and WS upgrades, security headers, WS hardening (maxPayload, heartbeat, malformed-upgrade guard), migration lock + downgrade guard, `OKX_REST_HOST` allow-list, password min 12 chars, Docker non-root.
- Not verified: `docker build` (no Docker on this machine).
- Open (suggested by review, not done): session revocation on password change; `Secure` cookie relies on proxy `x-forwarded-proto`; process-wide single-instance lock (phase 3/6: disable rolling deploy in Coolify).
