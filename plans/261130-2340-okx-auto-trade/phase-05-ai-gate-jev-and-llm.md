---
phase: 5
title: "AI Gate (Jev + LLM)"
status: in-progress
priority: P2
effort: "1.5d"
dependencies: [3, 4]  # 4 only for fill-simulator used by shadow tracker
---

# Phase 5: AI Gate (Jev + LLM)

## Context Links
- [API docs verification → TypeSafe Jev](./research/api-docs-verification.md#typesafe-jev-)
- Alpha Arena (LLM-only trading failures): https://decrypt.co/345006

## Overview
Two-step AI review of the top ranked candidates: TypeSafe Jev (fast, typed, ~$0.00002/call) then an LLM (Claude) review that may only **approve / veto / reduce size**. Includes a shadow tracker that measures whether AI vetoes actually help, so AI can be switched off if it adds no value.

## Key Insights
- Jev is "not a calculator", reads literally, score levels weakly calibrated, choice biased to first option ⇒ give it pre-digested qualitative facts (the `facts[]` from phase 3), one judgment per question, avoid `choice`.
- AI cannot be backtested cheaply ⇒ evaluate it forward: record the hypothetical outcome of every AI-reviewed candidate (approved and vetoed) with the phase 4 fill simulator.
- Fail-closed: Jev/LLM timeout, error, budget exhausted ⇒ no trade, explicit reason in funnel.
- Cache by `instId + candleTs + direction` so rescans never pay twice.

## Requirements
- Functional: `AI_GATE_MODE=off|jev|jev+llm` (default `jev+llm`). Events on stages `jev`, `llm` with metrics (scores, probabilities, verdict, latency, tokens, cost).
- Functional: Jev questions:
  - `setup_quality` (score, 5 levels: 0 "facts contradict the trade" … 4 "textbook setup, all facts aligned").
  - `contradiction` (noul: "Do the facts contain a signal that contradicts a {direction} trade?").
  - Pass if `setup_quality ≥ 2.5` and `contradiction < 0.4` (config).
- Functional: LLM returns structured JSON `{verdict: "approve"|"veto"|"reduce", confidence: 0..1, reasons: string[], key_risk: string}`; `reduce` ⇒ size × 0.5. LLM never changes entry/SL/TP or proposes trades.
- Functional: budget guard: max LLM calls/day (default 100) and max USD/day (default $3); exceeded ⇒ `AI_BUDGET_EXHAUSTED` reject.
- Non-functional: Jev timeout 3s, LLM timeout 30s; 1 retry with backoff only on 429/529/5xx.

## Architecture
```
src/server/ai/ai-state-builder.ts        Candidate + regime + positions → Jev state object, LLM user prompt
src/server/ai/jev-gate-client.ts         fetch POST https://api.typesafe.ai/v1/systemone, model pinned "jev-1.14.0"
src/server/ai/llm-review-client.ts       @anthropic-ai/sdk, structured output, model from LLM_MODEL
src/server/ai/ai-gate.ts                 orchestration, cache, budget, events
src/server/ai/shadow-outcome-tracker.ts  resolves hypothetical outcomes each cycle via backtest/fill-simulator
src/server/db/ai-review-store.ts         ai_reviews, shadow_outcomes tables
src/server/api/ai-routes.ts              GET /api/ai/reviews?instId, GET /api/ai/stats
```
Flow per cycle: rank top 3 → Jev (parallel) → survivors → LLM (sequential, max 3) → approved list to risk stage (phase 6).
LLM input: candidate facts + score breakdown + Jev answers + last 48 1H and 30 4H candles (compact OHLCV rows) + funding/OI + BTC regime + open positions (direction, instId) for concentration awareness.
System prompt essentials: "You are a risk reviewer. Default to approve. Veto only for a concrete, specific reason visible in the data (e.g. major resistance overhead, exhaustion, news-like spike, correlated exposure). Reduce when the setup is valid but risk is elevated."

## Related Code Files
- Create: files above + `ai-state-builder.test.ts`, `jev-gate-client.test.ts` (request shape + threshold logic on recorded real response fixture), `ai-gate.test.ts` (fail-closed paths, cache, budget)
- Modify: `engine/scan-cycle.ts` (insert AI stage), `database.ts` (migrations), `config.ts` (`TYPESAFE_API_KEY`, `ANTHROPIC_API_KEY`, `LLM_MODEL`, `AI_GATE_MODE`, budgets)

## Implementation Steps
1. Load the `claude-api` skill before writing `llm-review-client.ts` (current SDK structured-output usage, model ids). Default `LLM_MODEL=claude-sonnet-5-5`; `claude-haiku-5-5` as cheaper option.
2. State builder: facts as short declarative sentences; numbers only as context, never requiring Jev to compare them.
3. Jev client: one real call on a sample candidate, save the response as a test fixture (real data, not invented).
4. LLM client with JSON validation; invalid JSON ⇒ treat as error ⇒ fail-closed.
5. `ai-gate.ts`: cache, budget, events, persistence (store prompts/responses for audit).
6. Shadow tracker: on each cycle, resolve open shadow records with new candles (SL/TP/time stop), store R.
7. `/api/ai/stats`: approved vs vetoed counts and avg R, Jev-reject vs pass avg R.

## Todo List
- [ ] State builder
- [ ] Jev client + fixture
- [ ] LLM client (claude-api skill)
- [ ] AI gate orchestration + budget + cache
- [ ] Shadow tracker + stats API

## Success Criteria
- [ ] Tests: Jev/LLM timeout, 401, 429-exhausted, invalid JSON, budget exceeded ⇒ each yields a reject event with its own reason code and no order.
- [ ] Demo run: every AI review visible with verdict + reasons + latency + cost.
- [ ] After ≥50 resolved shadow records: stats endpoint reports whether vetoed candidates performed worse than approved; if not, set `AI_GATE_MODE` accordingly (decision logged in docs).

## Risk Assessment
- Jev API experimental/changes → pinned model, thin adapter, fixture test catches shape drift.
- LLM inconsistency → veto-only authority, logged reasoning, shadow stats decide its fate.
- Prompt injection via market data: negligible (numeric exchange data only), but instrument names are inserted as data, not instructions.

## Security Considerations
- API keys from env; never sent to UI; redact in stored requests.

## Next Steps
Phase 6 consumes approved candidates + size multiplier.

## Build log (2026-12-01)
Built and unit-tested (260 tests pass); not yet run against the real Jev/Anthropic APIs (no keys used so far).
- Done: `ai-types`, `ai-state-builder`, `jev-gate-client`, `llm-review-client` (SDK, JSON-schema output, `effort: low`, no fallbacks: a refusal is just another fail-closed reject), `ai-gate`, `ai-service`, `shadow-outcome-tracker`, `ai-review-store` (migration 7), `ai-routes` (`/api/ai/reviews`, `/api/ai/stats`), config + `.env.example`, wiring in `scan-engine` (gate runs after the scan on ok cycles with candidates; events appended to the cycle; `CycleSummary.aiReviews`).
- Deviations: the gate hooks in `scan-engine.ts`, not `scan-cycle.ts` (the cycle stays pure); `AI_GATE_MODE` defaults to `jev+llm` but a missing key rejects every candidate with `AI_NOT_CONFIGURED` instead of refusing to boot; cache and budget live in the DB (survive restarts); `LLM_MODEL` is limited to models with a known price.
- Still open: (1) the real Jev response fixture needs `TYPESAFE_API_KEY` (tests use stubbed `fetch`); (2) one real LLM call to check the structured-output shape; (3) the >=50 resolved shadow records decision needs live candidates (none while the regime is bear/chop).
