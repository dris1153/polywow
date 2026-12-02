---
phase: 4
title: "Positions, log, gate, command palette"
status: pending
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
