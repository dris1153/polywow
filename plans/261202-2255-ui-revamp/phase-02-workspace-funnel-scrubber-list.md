---
phase: 2
title: "Workspace: funnel, cycle scrubber, pair list"
status: pending
priority: P2
effort: "1d"
dependencies: [1]
---

# Phase 2: Workspace: funnel, cycle scrubber, pair list

## Overview
The new home: a hero verdict, a funnel strip, a cycle scrubber and a filterable list of every pair in the selected cycle. Selecting a pair opens the dossier pane (empty placeholder until phase 3).

## Requirements
- Functional:
  - Cycle scrubber in the top strip: shows the last N cycles (default 48, up to the 30-day retention), "live" jumps to latest; selection stored in the URL (`#/?cycle=ID`); keyboard left/right.
  - Hero verdict (regime sentence, last/next scan, scan-now) with a health ring (data errors, failed cycle) in the NetPulse spirit.
  - Funnel strip with "dropped here" counts and delta vs the previous cycle (Rybbit spirit); clicking a stage filters the list by that stage's rejects, grouped by reason chip.
  - Pair list: every pair seen in the cycle, sorted by how far it got in the funnel, columns: pair, furthest stage, outcome chip, score (if any), regime fit; text filter, stage filter, reason filter.
- Non-functional: list of ~500-700 events per cycle renders without jank (virtualise or cap with "show more"); cycle switch under 300 ms from cache.

## Architecture
- `state/cycle-store.tsx`: `selectedCycleId` (from URL), `cycles` (list from `/api/cycles?limit=`), `events` of the selected cycle (`/api/cycle?id=`), live mode follows the WebSocket `cycle`/`decision` topics (reuse the existing `dashboard-store`; this store wraps it).
- `lib/pairs.ts`: reduce a cycle's events into one row per instrument: furthest stage reached, final outcome, reason code, score, direction; reuses `lib/funnel.ts` (`stageStats`, `groupRejects`, `fateOf`).
- Components: `components/workspace/{cycle-scrubber,hero-verdict,funnel-strip,pair-list,filter-bar}.tsx`, `pages/workspace-page.tsx`.
- Route: `#/` is the workspace; old `#/pair/:id` stays until phase 3.

## Related Code Files
- Create: `src/web/state/cycle-store.tsx`, `src/web/lib/pairs.ts`, `src/web/lib/pairs.test.ts`, `src/web/components/workspace/*`, `src/web/pages/workspace-page.tsx`
- Modify: `src/web/lib/funnel.ts` (delta vs previous cycle), `src/web/lib/hooks.ts` (query params in route), `src/web/components/shell/top-strip.tsx`, `src/web/app.tsx`
- Delete: `src/web/pages/funnel-page.tsx` (after parity), `components/decision-funnel.tsx`, `components/stage-drawer.tsx` (folded into the list)

## Implementation Steps
1. Extend the hash router to carry query params; write `cycle-store` with URL as source of truth.
2. `lib/pairs.ts` + unit tests (event fixtures built from real recorded cycle JSON from the scratch DB, not invented).
3. Scrubber (tick marks per cycle, hover shows regime + candidate count, drag and arrow keys).
4. Hero verdict + funnel strip with deltas and "dropped here".
5. Pair list with filters; stage/reason chips drive the filter.
6. Wire selection into the URL; keep placeholder dossier pane.
7. Screenshots; compare against current funnel page to confirm no information was lost.

## Success Criteria
- [ ] Scrubbing to an old cycle changes funnel numbers, list and candidates consistently; reload keeps the selection.
- [ ] Clicking a funnel stage lists exactly that stage's rejects; per-reason counts sum to `in - pass` of the stage.
- [ ] 700-event cycle scrolls smoothly; cycle switch feels instant.
- [ ] `pairs.ts` tests pass; typecheck/build clean.

## Risk Assessment
- State complexity: one store keyed by `cycleId`; no duplicate fetch logic in components.
- Retention (30 days) means very old cycles disappear: scrubber shows only what exists.
- Large lists: cap and virtualise rather than adding a heavy table library.
