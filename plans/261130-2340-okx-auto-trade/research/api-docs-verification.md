# API Docs Verification (2026-11-30)

Sources: official OKX v5 docs (https://www.okx.com/docs-v5/en/, page fetch truncated ~380k chars), OKX best-practice page (https://www.okx.com/docs-v5/trick_en/), TypeSafe docs (https://docs.typesafe.ai, https://api.typesafe.ai/openapi.json).
Legend: ✅ verified from official docs · ⚠️ prior knowledge / third-party, MUST re-verify in docs at implementation.

## OKX

### Hosts & demo
- ✅ REST host: `https://openapi.okx.com` (US/AU → `us.okx.com`, EU → `eea.okx.com`). Keep host in config.
- ✅ Demo REST = same host + header `x-simulated-trading: 1`.
- ✅ WS live: `wss://ws.okx.com/ws/v5/{public|private|business}`.
- ✅ WS demo: `wss://wspap.okx.com/ws/v5/{public|private|business}`.
- ✅ Demo API keys created separately: Trade → Demo Trading → Personal Center → Demo Trading API. Demo keys don't expire.
- ✅ Demo unsupported: withdraw, deposit, purchase/redemption.
- ✅ `POST /api/v5/account/demo-adjust-balance` exists (demo-only). **Do NOT use it in app code** (user requirement: no demo-specific logic).
- ⚠️ Candle channels (`candle1H`, `candle4H`) live on **business** WS.

### Auth
- ✅ REST headers: `OK-ACCESS-KEY`, `OK-ACCESS-SIGN`, `OK-ACCESS-TIMESTAMP`, `OK-ACCESS-PASSPHRASE`, `Content-Type: application/json`.
- ✅ Timestamp ISO-8601 UTC ms (`2020-12-08T09:08:57.715Z`), skew ≤30s else `50102`. Sync via `GET /api/v5/public/time`.
- ✅ Prehash `timestamp + METHOD + requestPath(+query) + body`; HMAC-SHA256(secret) → Base64.
- ✅ WS login `{"op":"login","args":[{apiKey,passphrase,timestamp,sign}]}`; timestamp **Unix seconds**; prehash `timestamp + 'GET' + '/users/self/verify'`. Fail → `60009`.
- ✅ Keepalive: send string `ping` if no message for N<30s, expect `pong`, else reconnect.
- ✅ WS limits: 3 conn/s per IP; 480 subscribe/login per conn per hour.

### Account / positions
- ✅ `GET /api/v5/account/config` (5/2s) → `posMode` (`net_mode` | `long_short_mode`), `acctLv`.
- ✅ `POST /api/v5/account/set-position-mode` (5/2s) — requires no positions/pending orders.
- ✅ `POST /api/v5/account/set-leverage` (20/2s) `{instId, lever, mgnMode:"isolated"}` (+`posSide` only in long_short_mode).
- ✅ `GET /api/v5/account/balance` (10/2s) → `totalEq`, `details[]{ccy, eq, availBal, availEq, upl}`.
- ✅ `GET /api/v5/account/positions` (10/2s) `instType=SWAP` → `instId, mgnMode, posSide, pos (net: +long/−short), avgPx, markPx, upl, lever, liqPx, margin, realizedPnl, fee, fundingFee, closeOrderAlgo[]`.
- ✅ Instruments fields: `ctVal, ctValCcy, ctType, lotSz, minSz, tickSz, settleCcy, state, listTime, lever(max)`. Public endpoint `GET /api/v5/public/instruments?instType=SWAP` ⚠️ (section truncated; field set same).

### Trading
- ✅ `POST /api/v5/trade/order` body example `{instId, tdMode:"isolated", clOrdId, side, ordType, px, sz}`; `sz` in **contracts**.
- ✅ `clOrdId`: alphanumeric, case-sensitive, ≤32 chars, unique among pending orders.
- ✅ Response `data[]{clOrdId, ordId, sCode, sMsg}`; envelope `{code:"0", msg, data}`.
- ✅ Optional header `expTime` (Unix ms) — order dropped if processed later. Use it.
- ✅ Cancel `POST /api/v5/trade/cancel-order`, amend `POST /api/v5/trade/amend-order` (≤3 in-flight amends/order).
- ⚠️ `ordType`: `market | limit | post_only | fok | ioc`.
- ⚠️ `attachAlgoOrds: [{tpTriggerPx, tpOrdPx, slTriggerPx, slOrdPx, tpTriggerPxType, slTriggerPxType}]`; `*OrdPx = "-1"` = market. Use `slTriggerPxType: "mark"`.
- ⚠️ `POST /api/v5/trade/order-algo` (`ordType: conditional|oco|move_order_stop`), `POST /api/v5/trade/amend-algos`, `POST /api/v5/trade/close-position {instId, mgnMode}`.
- ✅ Pending caps: TP/SL algo 100/instrument; 500 pending/symbol; sub-account 1000 order req/2s (err `50061`). Rate-limit err `50011`.

### Market data ⚠️ (section truncated — verify)
- ✅ (verified live 2026-12-01) `GET /api/v5/market/candles?instId&bar=1H|4H&limit≤300` (`4Hutc` invalid → 51000; 4H opens on UTC 4h boundaries); `history-candles` accepted limit 101 but we cap at 100. Row: `[ts,o,h,l,c,vol(contracts),volCcy(base),volCcyQuote(USDT),confirm]`, newest first, `confirm=0` for the current candle.
- ✅ Verified live on demo: `place order` with `attachAlgoOrds:[{slTriggerPx, slOrdPx:"-1", slTriggerPxType:"mark"}]` + `post_only` + `tdMode:isolated` + `expTime` header works; pending order echoes `attachAlgoOrds[].attachAlgoId`; `cancel-order` ok. Demo account is `acctLv=2`, `posMode=net_mode`; business WS carries `candle1H`, public WS `tickers`, private WS login (seconds timestamp) + `account` OK.
- `GET /api/v5/market/tickers?instType=SWAP` → `last, bidPx, askPx, vol24h, volCcy24h`.
- `GET /api/v5/public/funding-rate?instId` → `fundingRate, nextFundingTime`; `GET /api/v5/public/funding-rate-history` (≤100/req, limited history depth).
- `GET /api/v5/public/open-interest?instType=SWAP` → `oi, oiCcy`.

## TypeSafe Jev ✅
- `POST https://api.typesafe.ai/v1/systemone`, `Authorization: Bearer $TYPESAFE_API_KEY`.
- Models: `jev-latest` (→1.14.0), pinned `jev-1.14.0`, `jev-1.13.0`. **Pin a version** for reproducibility; log response `model`.
- Request `{model, state: string|object|array, questions: {name: Q}}`. Q types:
  - `noul` `{type, instructions?, criteria?:{true,false}}` → `{noul: p∈[0,1]}`
  - `choice` `{type, criteria:{opt: desc} (1–255), instructions?}` → `{choice, confidence, probabilities}`
  - `score` `{type, criteria:[level0..levelN] (1–10), instructions?}` → `{score (fractional), confidence, probabilities}`
- Response `{model, answers, usage:{input_tokens, output_tokens}}`. No reasoning text.
- Limits: 64k tokens/request, 32k/question (default). Body ≤32MiB.
- Errors: 400/422 invalid, 401 bad key, 413, 429 rate limit, 529 overloaded (backoff). Rate limits per org (console only).
- Price: $0.042 / 1M input tokens; output free. Latency ~100ms (third-party).
- Limitations (official): **not a calculator** (no numeric comparison), literal wording, score levels weakly calibrated, choice biased to first option, irrelevant state hurts. ⇒ Feed pre-digested qualitative facts, one judgment per question.
