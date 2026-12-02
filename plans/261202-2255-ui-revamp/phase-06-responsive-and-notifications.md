---
phase: 6
title: "Responsive phone view and notifications"
status: pending
priority: P3
effort: "0.5d"
dependencies: [5]
---

# Phase 6: Responsive phone view and notifications

## Overview
Make the dashboard usable at 390px for the "check on it from my phone" case, and add in-tab browser notifications for the events that matter. Light theme, compare-two-sides and sound stay out of v1.

## Requirements
- Functional:
  - Phone layout: rail becomes a bottom bar (Home, Positions, Log, Gate, More); scrubber collapses to a compact picker; pair list full width; dossier as a bottom sheet; header keeps env badge, engine pill, Pause and Kill reachable in two taps.
  - Funnel strip becomes a vertical stack on narrow screens; tables become card lists.
  - Notifications (Notification API, opt-in, only while a tab is open): new candidate, engine halted, kill, API/data failure, order placed. Rate-limited, deduplicated per event id, off by default with a clear toggle in the palette/rail.
- Non-functional: no horizontal scroll at 360-430px; touch targets >= 44px; Kill keeps its typed confirmation (on-screen keyboard friendly).

## Architecture
- Layout switches with Tailwind breakpoints plus one `useIsPhone` hook for structural changes (bottom bar, sheet); no duplicate page trees.
- `lib/notify.ts`: permission request, `notify(event)` with throttle and dedupe; subscribes to the existing `decision`/`cycle` socket topics via the store.
- Out of scope: push when the tab is closed (needs service worker + VAPID + server push).

## Related Code Files
- Create: `src/web/lib/notify.ts` (+ test for throttle/dedupe), `src/web/components/shell/bottom-bar.tsx`, `src/web/components/bottom-sheet.tsx`
- Modify: shell, workspace, dossier, positions/log/gate pages for responsive layouts, `lib/commands.ts` (toggle notifications)

## Implementation Steps
1. Bottom bar + sheet primitives; breakpoint audit of each page.
2. Card-list variants for tables; vertical funnel.
3. `notify.ts` with tests; opt-in toggle; wire the event triggers.
4. Screenshots at 360/390/430 and 1024; manual check of the Kill flow at 390px.

## Success Criteria
- [ ] No horizontal scroll at 360, 390, 430, 1024 and 1440 widths on all pages.
- [ ] Pause and Kill reachable in two taps on a phone; Kill still needs typing KILL.
- [ ] Notifications fire once per event, never when permission is denied, and never leak any secret or full prompt text.
- [ ] Tests, typecheck, build clean.

## Risk Assessment
- Notification spam during a bad data hour: throttle (max one per kind per 5 minutes).
- Bottom sheet focus handling: reuse native `<dialog>` patterns.
- Real phone testing is limited to emulated viewports; say so in the build log.
