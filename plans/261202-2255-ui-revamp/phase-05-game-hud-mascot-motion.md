---
phase: 5
title: "Game HUD, mascot, microcopy, motion"
status: in-progress
priority: P3
effort: "0.5d"
dependencies: [4]
---

# Phase 5: Game HUD, mascot, microcopy, motion

## Overview
The personality layer, strictly discipline-based: Live License, Safety shield, clean-cycle streak, milestone badges, the fox mascot with a few states, witty microcopy, and a motion polish pass. Quiet mode turns the playful parts into plain status.

## Requirements
- Functional:
  - **Live License**: locked/unlocked from the real gate result; progress = gate checks passed of total (from `/api/gate` + latest report). Copy is honest: while FAIL, "licence not granted, the bot stays in the practice yard".
  - **Safety shield**: intact when engine is not halted and every open engine position has an exchange stop (engine state + `SL_MISSING_FIXED` events); broken on halt/kill.
  - **Clean streak**: consecutive latest cycles with `status ok` and `dataErrors = 0`.
  - **Badges**: "AI saved N bad trades" (only when shadow sample >= 50 per side), "First demo fill", "7 clean days". No badge may reference PnL, win rate or returns.
  - **Fox**: states sleeping (chop/shock/unknown), sniffing (scanning), alert (candidates present), shield (halted), sad (API/data failure); sits in the rail footer and in empty states.
  - **Microcopy** table in `lib/microcopy.ts` (regime verdicts, vetoes, kill, empty states), Vietnamese-friendly keys but English strings in code unless the user asks otherwise.
  - Quiet mode toggle (persisted in localStorage with try/catch) replaces fox and jokes with plain labels.
- Non-functional: all motion respects `prefers-reduced-motion`; animation only on value change; no layout shift from HUD elements.

## Architecture
- `lib/game-state.ts`: pure function from (status, engine, gate, cycles, events, ai stats) to HUD state; unit-tested including the "never mentions PnL" rule (type-level: the input has no pnl fields).
- `components/game/{live-license,safety-shield,clean-streak,badges,fox}.tsx`; fox = inline SVG components with CSS-driven states.
- Motion tokens in `styles.css` (durations, easings) following the transitions-dev scale; number tick component for stage counts and equity; funnel pulse while scanning; ring draw on score.

## Related Code Files
- Create: `src/web/lib/{game-state,microcopy}.ts` (+ `game-state.test.ts`), `src/web/components/game/*`, `src/web/components/number-tick.tsx`
- Modify: `components/shell/rail.tsx`, `components/workspace/hero-verdict.tsx`, `pages/gate-page.tsx`, `styles.css`

## Implementation Steps
1. Load `transitions-dev` (+ `transitions-polish`); define motion tokens.
2. Implement `game-state.ts` with tests (gate FAIL keeps licence locked; shield breaks on halt; streak resets on a failed cycle).
3. Draw the fox states (small, flat, champagne/ink palette) and the HUD components.
4. Apply microcopy and number ticks; funnel pulse; check reduced-motion and Quiet mode.
5. Screenshots per fox state (seed events where a real state is not reproducible, flagged as seed).

## Success Criteria
- [ ] With the real database (gate FAIL), the licence shows locked with its real progress.
- [ ] Grep proves no HUD component imports PnL/return data.
- [ ] Quiet mode removes the fox and jokes everywhere; reduced-motion disables all non-essential animation.
- [ ] Tests, typecheck, build clean.

## Risk Assessment
- Mascot cheesiness: small, optional, never blocks content.
- Gamification drifting toward performance rewards: enforced by the type-level input and the grep check.

## Build log (2026-12-02)
Built and checked in headless Chrome on a scratch server over a copy of the real database. typecheck, 345 tests (7 new) and build clean; every new file under 200 lines.
- `lib/game-state.ts`: pure function; its input type has no PnL, return, equity or win-rate field. A test greps `game-state.ts`, `microcopy.ts` and `components/game/*` for those words. `state/game-store.tsx` feeds it from `/api/gate` + latest report (check counts), `/api/engine`, the 200 latest cycles, `/api/events?stage=manage` (`SL_MISSING_FIXED` in the last 24 h), `/api/ai/stats` (only `resolved` counts), `/api/trades?limit=1` and the live socket flag.
- Real state: licence "Locked · 3/8", shield Intact, clean cycles 8, "First demo fill" earned (the engine's FIL trade), fox sleeping (market chop, no candidates).
- Fox (inline SVG, `components/game/fox.tsx`) moods: sleeping, sniffing, alert, shield, sad. All five were rendered by rewriting API responses in the QA browser (scanning, candidate present, engine halted, last cycle failed); nothing was seeded in the database. Shield also checked for cracked (restored stop) and off (engine disabled).
- Rail footer HUD: fox + mood line, licence (links to the gate page), safety shield, clean cycles, Quiet mode checkbox. Gate page: badge panel under the licence header. Empty states (pair list, log, engine trades) use a sleeping fox. Quiet mode (localStorage, in-memory fallback) hides every fox and swaps in plain sentences; it persisted over a reload.
- Motion: `NumberTick` on clean cycles and funnel stage counts, health ring dash transition, fox breathing/sniffing keyframes, all under the existing `prefers-reduced-motion` rule.
- Deviations: the "AI saved N bad trades" badge is replaced by "Enough data to judge the AI" (50 resolved shadow trades on each side), because "saved trades" would be a result figure and the plan forbids those in the HUD. No separate microcopy for regime verdicts or kill: the hero verdicts keep their existing plain text. The HUD sits in the rail footer, which is hidden below `lg`; phone layout is phase 6.
- Note: a scratch server must set `DASHBOARD_PASSWORD` (not `PASSWORD`); the first attempt picked up the real password from `.env`, so it was restarted before any login.
