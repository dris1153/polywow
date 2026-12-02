# Development Roadmap

Source of truth: `plans/261130-2340-okx-auto-trade/plan.md`.

| Phase | Name | Status |
|-------|------|--------|
| 1 | Project Foundation | Completed (pending user review) |
| 2 | OKX Client & Demo Toggle | Completed (pending review) |
| 3 | Scanner, Signals & Decision Events | Completed (pending review) |
| 4 | Backtester & Go/No-Go Gate | Completed; first strategy FAILS the gate (live blocked) |
| 5 | AI Gate (Jev + LLM) | Code built and tested; needs API keys for the real-call fixture and a demo run |
| 6 | Risk Engine & Execution | Code built and verified against the demo API; off by default (EXECUTION=1); 2-week demo soak not started |
| 7 | Visual Dashboard | Built; 5 pages + controls checked in a real browser at 1440 and 1024 px (LIVE styling not exercised) |
| 8 | XS Momentum Forward Test | In progress (demo executor built; first rebalance 2026-12-03 00:00 UTC) |

UI revamp (cockpit dashboard): plan at `plans/261202-2255-ui-revamp/plan.md`, 6 phases, status pending (planned 2026-12-02).
