---
phase: 6
title: "Responsive phone view and notifications"
status: in-progress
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

## Build log (2026-12-02)
Built and checked in headless Chrome (emulated phone viewports, touch on) against a scratch server on a copy of the real database. typecheck, 352 tests (7 new) and build clean; every file under 200 lines. Real phones were not used.
- Layout: below Tailwind `sm` (640px) the rail is hidden and a bottom bar (Home, Positions, Log, Gate, More) takes over; above it nothing changed. One `useIsPhone` hook, used only to swap the dossier pane for a bottom sheet; everything else is CSS breakpoints, no duplicate page trees. The top strip is no longer sticky on phone; the cycle picker collapses to a one-line label with the same step and Live buttons; the funnel is a 2-column grid; open positions and engine trades become card lists.
- "More" sheet (native `<dialog>`, `components/bottom-sheet.tsx`): environment badge and "Switch environment…" (disabled with the reason while the engine runs), search, the discipline HUD with Quiet mode, notifications, status dots, sign out.
- Pause and Kill stay in the header on phone (44x44), so Kill is one tap and then the typed KILL confirmation; in QA the dialog opened with the confirm button disabled and no POST was sent. The header "Go live" button is hidden on phone (it lives in More and the palette).
- Overflow audit at 360, 390, 430, 1024 and 1440 on workspace, workspace with a pair open, positions, log and gate: no horizontal page scroll anywhere. Touch targets: buttons, form fields, scrubber buttons and the dossier close are >= 44px on phone; the only exception left is the TradingView attribution link inside the chart, which the library requires.
- Notifications (`lib/notify.ts`): off by default; turning on asks the browser and stays off if refused or unsupported. Triggers: new candidates (one per cycle), engine halted, kill switch, failed scan, order placed. Each id at most once, one per kind every 5 minutes, text is fixed wording with pair names only (never reason text). Toggle in the rail footer, the More sheet and the palette. Unit tests cover dedupe, throttle, wording and that reason text never leaks. Not tested end to end: the scratch database had no live candidate or order event to make the socket fire, so delivery was checked only up to the preference being stored (with a stubbed Notification).
- Known limit: notifications arrive only while a tab is open (no service worker or push, as planned). Light theme, compare-two-sides and sound remain after v1.
