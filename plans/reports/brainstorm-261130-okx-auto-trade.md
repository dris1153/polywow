# Brainstorm: OKX Auto-Trade (Futures) + Decision Visualizer

Date: 2026-11-30 | Project dir was empty (greenfield).

## Problem
Bot tự quét cặp perp USDT-margined trên OKX, chọn long/short, AI chẩn đoán lại, đặt lệnh. UI phải cho thấy **toàn bộ quá trình quyết định** (vì sao chọn / vì sao loại / AI nói gì). Toggle Demo/Live chỉ đổi môi trường, logic y hệt.

## Decisions (user-confirmed)
- Kiến trúc A: rule engine + Jev (fast gate) + LLM (veto/giảm size) + hard risk engine.
- Style: swing 1H–4H.
- Risk mặc định "thận trọng": lev ≤3x, isolated, ≤1% equity/lệnh, ≤3 vị thế, dừng khi lỗ ngày ≥3% / DD ≥10%, SL bắt buộc đặt trên sàn.
- Auto đủ + Pause / Kill-switch (+ tuỳ chọn "xác nhận tay").
- Stack: TypeScript, Node backend + React/Vite UI, deploy Docker lên Coolify VPS 24/7.
- Backtest rule layer trước live (bắt buộc gate).
- "AI Jev" = TypeSafe Jev (System One): API `POST /v1/systemone`, nhận state string + typed questions, trả typed decisions (bool/choice/score). Experimental, không có SDK, dùng fetch. Verify docs chính thức trước khi code (base URL / mã lỗi 401 vs 403 các nguồn mâu thuẫn).

## Options
| | A Rule + Jev + LLM veto (chọn) | B LLM tự quyết | C Rule + ML riêng |
|---|---|---|---|
| Phức tạp | Vừa | Thấp | Cao |
| Backtest được | Phần rule: có | Không (non-deterministic, cost) | Có |
| Rủi ro | Thấp, AI chỉ veto | Cao: Alpha Arena 4/6 model lỗ, over-trade (1418 lệnh/vòng), prompt-sensitive | Overfit |
| Visual funnel | Tự nhiên (mỗi gate = 1 stage) | Khó giải thích | Khó giải thích |

Simplest viable = A. B bị loại. C để phase sau khi có data thật.

## Assumptions bị thách thức
1. **"Nhiều lợi nhuận nhất"**: không ai đảm bảo được. Edge retail nhỏ, phí ăn mòn (funding-carry BTC backtest: +5.2% trước phí, -1.5% sau phí taker). Lợi thế thực đến từ: khung 4H–6H (ít phí), regime filter, no-trade filter, sizing theo ATR, SL cứng. AI không tạo edge, chỉ lọc.
2. **Demo = bằng chứng có lãi?** Không. Demo dùng giá thật nhưng fill/slippage/thanh khoản không phản ánh live. Demo chỉ smoke-test pipeline. Backtest + walk-forward mới là bằng chứng; sau đó live size cực nhỏ.
3. **"Dùng toàn bộ API OKX"**: YAGNI. Chỉ cần ~15 endpoint (xem dưới). Dùng hết là phức tạp vô ích.
4. **Funding-rate edge** đang suy giảm (blog backtest 2026) → dùng làm *filter* (tránh vào crowded trade), không làm signal chính.
5. **LLM gọi mỗi cặp** là lãng phí: Jev lọc rẻ trước, LLM chỉ xem top 1–3 ứng viên đã qua risk pre-check.

## Architecture
```
Universe (~250 USDT swaps)
  → Liquidity filter (24h vol, spread, listing age)        ┐
  → Regime filter (BTC trend/vol, ADX)                      │ mỗi stage emit
  → Signal engine (trend+pullback / breakout, vol, OI,      │ DecisionEvent
     funding crowding) → score 0-100 + breakdown            │ {pair, stage, pass/fail,
  → Rank top N                                              │  reason_code, metrics}
  → Jev gate (typed: take? / confidence)                    │
  → LLM review (JSON: approve|veto|reduce_size + reason)    │
  → Risk engine (hard, code-only, AI không sửa được)        ┘
  → Execute: limit/post-only entry + SL/TP attached
  → Manage: trailing, time stop, kill-switch
```
- Mọi stage ghi DecisionEvent vào SQLite + push UI qua WebSocket. **Đây là lõi của phần visualize**, không phải thêm sau.
- Demo toggle = 1 flag `simulated`: REST thêm header `x-simulated-trading: 1`; WS đổi host sang `wspap.okx.com:8443` (public/private/business). Demo cần **API key riêng** tạo trong OKX demo mode. Mọi logic balance/sizing/risk dùng chung code path. Verify chi tiết WS demo ở docs chính thức OKX (nguồn tìm được là bên thứ ba).
- Đổi mode: stop engine → rebuild client → resume; banner màu cố định (DEMO xanh / LIVE đỏ) để không nhầm.

OKX endpoints cần (ước lượng): instruments, tickers, candles + history-candles, funding-rate, open-interest, account balance/config/set-leverage, order + algo order (SL/TP), positions, cancel, fills; WS: candle, tickers, account, positions, orders.
Rate limit: scan 250 cặp qua REST bị chặn → seed bằng REST theo batch, giữ top-N qua WS candle.

## UI (gọn, thiên visual)
1. **Funnel** (trang chính): 250 → 60 → 12 → 3 → 1, đếm live; click stage → danh sách cặp bị loại + reason chip ("volume thấp", "BTC regime xấu", "funding crowded"…). Banner trạng thái "Market chưa tốt: BTC chop, 0 tín hiệu".
2. **Pair detail**: lightweight-charts v5 (multi-pane: giá + volume + indicator), marker tín hiệu (`createSeriesMarkers`), price line entry/SL/TP, bar breakdown score, thẻ Jev + LLM verdict kèm lý do.
3. **Positions / PnL**: equity curve, vị thế mở, r-multiple.
4. **Timeline log**: feed quyết định theo thời gian, lọc theo pair/stage.
Header: Demo/Live switch, Pause, Kill, equity, daily PnL vs limit.

## Phases (mỗi phase có check)
1. OKX client (REST sign + WS) + demo flag; check: lấy balance demo & live cùng code path.
2. Scanner + signal + DecisionEvent + SQLite; check: unit test signal trên fixture nến.
3. UI funnel + log realtime.
4. Pair chart (lightweight-charts).
5. Backtester (history-candles, phí+slippage, walk-forward); **gate: không đạt ngưỡng (expectancy>0 sau phí, out-of-sample) thì không lên live.**
6. Jev + LLM gate; log cost/latency; so sánh backtest có/không AI (AI phải chứng minh cải thiện, không thì bỏ).
7. Execution + risk engine + kill-switch trên demo.
8. Live size tối thiểu.

## Risks
- Không có edge sau phí → backtest sẽ lộ sớm (đó là mục đích).
- API key live: lưu env/secret của Coolify, quyền chỉ Trade (không Withdraw), whitelist IP VPS.
- Jev experimental, API có thể đổi → bọc adapter mỏng, fail-closed (Jev/LLM lỗi = không vào lệnh).
- LLM non-deterministic: chỉ veto/giảm size; log prompt + response để audit.
- Mất kết nối khi giữ vị thế: SL phải nằm trên sàn (algo order), không chỉ trong bot.
- Lệnh trùng/restart: dùng `clOrdId` idempotent, reconcile vị thế khi khởi động.

## Sources
- OKX demo (third-party summary, cần verify docs chính thức): https://okx.com/docs-v5/en/ ; https://docs.ccxt.com/docs/comparisons/ccxt-vs-okx-api
- Trend-following 6H: https://arxiv.org/html/2602.11708v1 ; backtest fragility: https://arxiv.org/abs/2512.22476v1
- Alpha Arena: https://decrypt.co/345006 ; https://bitcoinmagazine.com/business/alpha-arena-reveals-ai-trading-flaws-western-models-lose-80-capital-in-one-week
- Lightweight Charts v5: https://www.tradingview.com/blog/en/tradingview-lightweight-charts-version-5-50837 ; https://tradingview.github.io/lightweight-charts/docs/migrations/from-v4-to-v5
- TypeSafe Jev: https://tanstack.com/ai/latest/docs/adapters/typesafe ; https://flaviocopes.com/jev/

## Unresolved
- Chưa chọn LLM provider cho tầng review (Claude/GPT/DeepSeek); đề xuất Claude Haiku/Sonnet tier rẻ, quyết ở phase 6.
- Ngưỡng chấp nhận backtest cụ thể (Sharpe/DD/expectancy) chưa chốt.
- Spot/hedge mode, 1 account hay nhiều: giả định 1 account, net mode, USDT-margined swap.
