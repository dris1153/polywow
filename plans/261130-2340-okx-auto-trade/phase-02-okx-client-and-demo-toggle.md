---
phase: 2
title: "OKX Client & Demo Toggle"
status: completed
priority: P1
effort: "2d"
dependencies: [1]
---

# Phase 2: OKX Client & Demo Toggle

## Context Links
- [API docs verification](./research/api-docs-verification.md) (✅ verified / ⚠️ re-check items)

## Overview
Thin, typed OKX v5 client: REST signer, rate limiter, WebSocket manager (public/private/business), and an `OkxEnvironment` that is the **only** place demo and live differ.

## Key Insights
- Demo vs live differs in exactly 3 things: REST header `x-simulated-trading: 1`, WS host (`wspap.okx.com` vs `ws.okx.com`), API key set. Everything else (balance, sizing, orders) is the same code path — user requirement.
- No SDK: raw `fetch` + `node:crypto` HMAC is ~60 lines and avoids a heavy dependency.
- REST timestamp is ISO ms; WS login timestamp is **Unix seconds**. Easy bug; test it.
- Server clock skew >30s ⇒ `50102`. Compute offset from `GET /api/v5/public/time` at boot and every hour.

## Requirements
- Functional: typed wrappers for only the endpoints we use (list below). `getBalance()` returns identical shape in demo and live.
- Functional: WS manager auto-reconnects with backoff (1s→30s), re-logins, re-subscribes, sends `ping` after 25s idle.
- Functional: `switchEnvironment(env)` tears down and rebuilds REST + WS clients (called only by engine when paused — phase 6).
- Non-functional: token-bucket limiter per endpoint group, below documented limits; retry only idempotent GETs on 5xx/`50011`; never auto-retry order POSTs (use `clOrdId` reconcile instead).

## Architecture
```
src/server/okx/
  okx-environment.ts     {env, restHost, wsHosts{public,private,business}, credentials, extraHeaders}
  okx-signer.ts          signRest(ts, method, path, body), signWsLogin(tsSeconds)
  okx-rest-client.ts     request<T>(method, path, {query, body, auth}) → data[]; throws OkxApiError{code,msg,sCode}
  okx-rate-limiter.ts    token buckets keyed by group ("market.candles", "trade.order", ...)
  okx-ws-connection.ts   one socket: connect, login, subscribe, ping/pong, reconnect, typed event emitter
  okx-ws-manager.ts      owns public/private/business connections for current env
  okx-market-api.ts      instruments, tickers, candles, historyCandles, fundingRate, openInterest, serverTime
  okx-account-api.ts     config, balance, positions, setLeverage
  okx-trade-api.ts       placeOrder, cancelOrder, amendOrder, placeAlgo, amendAlgo, cancelAlgos, closePosition, pendingOrders, pendingAlgos
  okx-types.ts           response types (strings as OKX returns; parse numbers at the edge with parseFloat)
```
Endpoints: `/public/time`, `/public/instruments`, `/market/tickers`, `/market/candles`, `/market/history-candles`, `/public/funding-rate`, `/public/funding-rate-history`, `/public/open-interest`, `/account/config`, `/account/set-position-mode`, `/account/balance`, `/account/positions`, `/account/positions-history` ⚠️, `/account/set-leverage`, `/trade/order`, `/trade/cancel-order`, `/trade/amend-order`, `/trade/order-algo`, `/trade/amend-algos`, `/trade/cancel-algos`, `/trade/close-position`, `/trade/orders-pending`, `/trade/orders-algo-pending`.
WS channels: public `tickers`; business `candle1H`, `candle4H`; private `account`, `positions`, `orders`, `orders-algo`.

## Related Code Files
- Create: files listed above + `okx-signer.test.ts`, `okx-environment.test.ts`, `okx-rest-client.test.ts`
- Create: `scripts/okx-smoke-test.ts` (prints server time offset, balance, positions, 3 candles)
- Modify: `src/server/config.ts` (expose env-specific credentials)

## Implementation Steps
1. Re-verify ⚠️ items in docs (candles row format, `attachAlgoOrds` fields, algo endpoints) before coding wrappers.
2. `okx-environment.ts`: build from config; `demo` adds `x-simulated-trading: 1` and `wspap` hosts. No other branching on `env` anywhere else (grep check in success criteria).
3. Signer + unit tests with a fixed timestamp/secret vector (compute expected Base64 once, assert).
4. REST client: time offset, headers, `expTime` header for order POSTs (now + 5s), envelope check `code !== "0"` ⇒ throw with per-item `sCode/sMsg`.
5. Rate limiter: buckets e.g. candles 30/2s, history 15/2s, balance 8/2s, positions 8/2s, set-leverage 15/2s, order 30/2s (stay ~25% under documented).
6. WS connection + manager; emit typed events (`candle`, `ticker`, `order`, `position`, `account`, `status`). Expose connection status for UI header.
7. Smoke script; run against demo.

## Todo List
- [ ] Verify ⚠️ endpoints
- [ ] Environment + signer + tests
- [ ] REST client + limiter
- [ ] WS connection/manager with reconnect + ping
- [ ] API wrappers
- [ ] Smoke test on demo

## Success Criteria
- [ ] `npm run okx:smoke` on demo prints balance (`totalEq`) and positions without error.
- [ ] Unit tests: signature vector, WS-login uses seconds, demo env sets header + wspap hosts, live env sets neither.
- [ ] `grep -rn "demo" src/server --include=*.ts` hits only `okx-environment.ts`, `config.ts`, and env-tag columns.
- [ ] Killing network for 60s → WS reconnects and resubscribes automatically (manual test, logged).

## Risk Assessment
- Docs page truncation left market-data and algo sections unverified → step 1 re-verification; wrappers are small so fixes are local.
- Region hosts (US/EU) differ → `OKX_REST_HOST` configurable.

## Security Considerations
- Secrets only in memory from env; never in logs/errors (redact headers in error messages).
- Live key must have Trade-only permission and IP binding (documented in go-live checklist).

## Next Steps
Phase 3 consumes market API + WS candles.

## Implementation Notes (2026-12-01)
- Added `okx-client-hub.ts` (owns current clients, hourly time sync, `switchTo(env)`) to satisfy the env-switch requirement.
- Verified against real demo (`npm run okx:smoke`, `-- --order-check`): REST market/account, WS public/business/private login, `post_only` + attached SL place/pending/cancel.
- Plan corrections found by verification: `4Hutc` is not a valid bar (use `4H`, already UTC-aligned); USDT live swaps = 160; demo balance mixes many currencies (totalEq ≈ $168k but USDT ≈ $3k) so phase 6 sizing must use the USDT margin balance (`availEq`/`eq` of USDT), not `totalEq`.
- Not yet exercised: algo endpoints (`order-algo`, `amend-algos`, `cancel-algos`, `close-position`, `orders-algo-pending`) are thin wrappers verified in phase 6's roundtrip; `positions-history` deferred to phase 6.
- Review fixes applied (code-reviewer 6.5/10): hub swaps only after the new set is synced and disposes the old one (`rest.dispose()` makes stale clients throw), serialized start/switch via generation counter, POST transport/5xx/bad-body failures throw `OkxAmbiguousError` (reconcile via required `clOrdId` + new `getOrder`), `Number('')` bug fixed with `optNum`/`reqNum` (empty prices are `null`, mandatory fields throw), signing and `expTime` now computed after rate-limit wait (cancels carry no `expTime`), WS login timeout + give-up after 3 rejected logins, handshake timeout, 10s pong timeout, `reconnected` event, only new subscriptions are sent, bare `okx.com` WS host fix, emergency endpoints have their own limiter budgets.
- Phase 3/6 must: refetch via REST on WS `reconnected`; treat `null` balance/price fields explicitly; read `hub.clients` each time (never cache).
- Known gaps left: a rejected subscription (bad instId) is replayed on reconnect; limiter shares one bucket for GET and POST `/trade/order`; credentials are plain enumerable fields on `rest.environment`.
