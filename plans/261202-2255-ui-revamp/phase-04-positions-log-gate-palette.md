---
phase: 4
title: "Positions, log, gate, command palette"
status: in-progress
priority: P2
effort: "1d"
dependencies: [3]
---

# Phase 4: Positions, log, gate, command palette

## Overview
Bring the remaining three pages into the new design, add the Ctrl+K command palette, and delete the superseded phase 7 pages and the temporary token aliases.

## Requirements
- Functional:
  - Positions: equity hero + meters (today vs daily-loss limit), open positions as rich rows (R now, distance to stop/target as a mini track), equity curve, trades table; engine-off banner kept.
  - Log: the timeline with the same chips/filters, sticky filter bar, cycle link on each row (jumps the scrubber to that cycle).
  - Gate: licence-style header (PASS/FAIL, config hash, why live is blocked), gate checks as meters, per-fold returns, AI value card (shadow stats) with the "not enough data" state.
  - Command palette (Ctrl+K / `/`): pages, pairs of the selected cycle, actions (Pause, Resume, Scan now, Go to latest cycle). Kill and env switch are listed but still open their confirm dialogs (typed `KILL`).
- Non-functional: palette opens under 100 ms, fully keyboard operable, focus trapped, labelled for screen readers.

## Architecture
- `components/palette/command-palette.tsx` (native `<dialog>` + combobox pattern), `lib/commands.ts` (registry: id, label, group, run, keywords, available(state)).
- Pages: `pages/{positions,log,gate}-page.tsx` replace the old ones; shared `components/stat.tsx`/`meter.tsx` from phase 1.
- Remove: alias tokens, `pages/{funnel,pair,timeline,backtest}-page.tsx` if still present, `header-bar.tsx`.

## Related Code Files
- Create: `src/web/components/palette/*`, `src/web/lib/commands.ts`, `src/web/lib/commands.test.ts`, `src/web/pages/{positions,log,gate}-page.tsx`
- Modify: `src/web/app.tsx` (routes `#/positions`, `#/log`, `#/gate`), `src/web/components/shell/rail.tsx`, `src/web/styles.css` (drop aliases)
- Delete: old pages and `header-bar.tsx`, unused components

## Implementation Steps
1. Restyle Positions (hero stats, rows with stop/target track, equity chart theme, trades table).
2. Restyle Log with cycle deep links; Gate page with licence header and meters.
3. Command registry + palette UI; wire actions to existing POST endpoints with the same confirmations.
4. Remove old pages/aliases; grep for dead imports; typecheck.
5. Screenshots 1440/1024/390; keyboard-only walkthrough (open palette, jump to pair, pause).

## Success Criteria
- [ ] No page of the old design remains; no unused file in `src/web`.
- [ ] Ctrl+K reaches every page, any pair of the selected cycle, and Pause/Resume/Scan now; Kill still requires typing KILL.
- [ ] `commands.test.ts` covers availability rules (e.g. Resume hidden when running, actions hidden when engine off).
- [ ] typecheck, tests, build clean.

## Risk Assessment
- Palette bypassing confirmations: all destructive commands only open the existing dialogs, tested.
- Feature creep in Positions: keep to the current data (no new endpoints).

## Build log (2026-12-02)
Built and checked in headless Chrome against a scratch server on a copy of the real database (22 real cycles, the real engine trade, report #5). typecheck, 338 tests and build clean; no source file over 200 lines; no unused file left in `src/web`.
- Routes renamed: `#/` workspace, `#/positions`, `#/log`, `#/gate` (old `#/timeline`, `#/backtest`, `#/pair/X` still work as redirects). Rail: Workspace, Positions, Log, Gate, plus a "Search or jump" button. Old pages (`timeline-page`, `backtest-page`) deleted; no token aliases had been needed.
- Positions: equity / today-vs-limit meter / engine-trades stats, equity curve, open positions table with an owner chip and a stop-to-target track (stop left, target right, entry tick, mark dot, % to each), engine trades table.
- Log: same filters and paging, rows link to their scan cycle when that cycle is browsable (engine and kill events have none), pair names open the dossier.
- Gate: licence header (lock, Granted / Not granted with the real reason, config hashes, "N of 8 checks" meter), report stats, gate checks, per-fold returns, AI value table.
- Command palette (Ctrl/Cmd+K or "/" outside text fields): pages, pairs of the selected cycle, Pause or Resume, Kill switch..., Switch environment..., Scan now, Back to the live cycle. Availability rules are unit tested; Kill and environment switch only open their normal confirmation dialogs through a small dialog bus. QA: the Kill command opened the typed-confirmation dialog and no POST was sent; "position" + Enter navigated; "sol" + Enter opened the SOL dossier.
- Deviations: no new endpoints; the palette is not wired to approve/reject candidates; mobile layouts are phase 6.
- Finding while checking Positions: the user's real server (EXECUTION on, engine running) placed a FIL-USDT-SWAP short on 2026-12-01 18:00 UTC: LLM reduce, risk OK (14636 contracts, risk 14.92 USDT), post-only order, filled 18:01, stop moved to break-even at +1R on 22:40 UTC. This is the first full run of the AI gate, risk engine and position manager on the demo account.
