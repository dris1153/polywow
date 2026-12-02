---
phase: 5
title: "Game HUD, mascot, microcopy, motion"
status: pending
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
