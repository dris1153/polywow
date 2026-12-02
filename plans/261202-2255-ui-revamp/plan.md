---
title: "Dashboard UI/UX Revamp: Cockpit"
description: "Dark-first mission-control dashboard with a cycle scrubber, pair dossier (why-trace), command palette, discipline-based game HUD and a small fox mascot."
status: in-progress
priority: P2
effort: 5d
branch: ""
tags: [frontend, ux, design-system]
blockedBy: []
blocks: []
created: 2026-12-02
---

# Dashboard UI/UX Revamp: Cockpit

## Overview
Replaces the phase 7 dashboard look and layout. Same stack (React 19, Tailwind v4, Lightweight Charts v5, hash router, existing REST/WS API). Core idea: one master-detail workspace where every "why was this pair dropped/chosen" question is answered without leaving the page, for any past scan cycle.

Context: [Brainstorm report](../reports/brainstorm-261202-ui-revamp.md) (decisions, Uizze references, risks). Supersedes the visuals of [phase 7](../261130-2340-okx-auto-trade/phase-07-visual-dashboard.md); data layer (`lib/api`, `lib/socket`, `state/dashboard-store`) is kept and extended.

## Locked decisions (do not reopen without the user)
- Primary use: deep investigation. Style: mission control, dark-first, obsidian + champagne gold (single accent), semantic colours long green / short coral / veto copper / reject gray.
- Game HUD rewards discipline and safety only. **Never** PnL, win streaks or profit badges (all 4 strategies failed the gate).
- Mascot (fox, inline SVG) + witty microcopy, with a "Quiet mode" toggle.
- v1 = dark + responsive phone view + in-tab notifications. Light theme, compare-two-sides and sound come after v1.
- Backend change allowed: only `threshold` in event metrics (phase 3).

## Phases

| Phase | Name | Status | Effort |
|-------|------|--------|--------|
| 1 | [Design system and shell](./phase-01-design-system-and-shell.md) | Completed (committed) | 1d |
| 2 | [Workspace: funnel, cycle scrubber, pair list](./phase-02-workspace-funnel-scrubber-list.md) | Completed (committed) | 1d |
| 3 | [Pair dossier and why-trace](./phase-03-pair-dossier-why-trace.md) | Completed (committed) | 1d |
| 4 | [Positions, log, gate, command palette](./phase-04-positions-log-gate-palette.md) | Completed (committed) | 1d |
| 5 | [Game HUD, mascot, microcopy, motion](./phase-05-game-hud-mascot-motion.md) | Completed (committed) | 0.5d |
| 6 | [Responsive phone view and notifications](./phase-06-responsive-and-notifications.md) | Built, awaiting review | 0.5d |

Order is strict: each phase leaves a working, deployable dashboard (the old pages stay reachable until their replacement lands in phase 2-4).

## Cross-cutting rules
- Follow `docs/code-standards.md`; kebab-case files under ~200 lines; no new router/state libraries; no mock data in the shipped app.
- Fonts are self-hosted (CSP is `default-src 'self'`); no CDN.
- Every colour has a non-colour cue (icon or label). `prefers-reduced-motion` respected everywhere.
- After each phase: `npm run typecheck`, `npm test`, `npm run build`, then headless-Chrome screenshots at 1440x900, 1024x768 and 390x844 against a scratch database (never the real one), and a short build log appended to that phase file.
- Visual references to re-open when tuning: NetPulse (health hero), Rybbit funnels (dropped-here), Bisonflow (shell, tables), Metryo (mono labels, pill), Homarr (tactile controls). Find them again with Uizze `find_ui_references`.
- Skills to load while building: `frontend-design`, `transitions-dev` (motion tokens), `dataviz` (chart colours), `ui-ux-pro-max` if needed.

## Success criteria (whole plan)
- [ ] Any scan cycle of the last 30 days can be opened from the scrubber, and clicking any pair shows its why-trace with real values vs thresholds.
- [ ] Home answers "what is the bot doing and why" in one screen at 1440x900; no page change needed to go from funnel stage to a single pair.
- [ ] LIVE environment is unmistakable on every screen; Kill and env switch keep their typed/explicit confirmations.
- [ ] Live License HUD shows the real gate state (currently locked); no HUD element reads or implies PnL.
- [ ] Phone view (390px) shows status, positions, Pause/Kill and the candidate list without horizontal scroll.
- [ ] typecheck, tests and build clean; every new file under 200 lines.

## Risks
- Gold accent vs copper veto confusion: separate hues, always icon plus label, check contrast (>= 4.5:1 for text).
- Scrubber plus dossier state complexity: URL (`#/pair/X?cycle=ID`) is the single source of truth.
- Why-trace needs thresholds: until phase 3 backend lands it falls back to `reasonText`.
- Mascot can feel cheesy: small, non-blocking, Quiet mode.
- Motion cost: animate on value change only, never on every poll.

## Next
`/ck:cook d:\Workspace\Personal\Web\polywow\plans\261202-2255-ui-revamp\plan.md` (phase 1 first, user review between phases).

## After v1 (2026-12-02)
Light theme and compare-two-sides, built after the six phases at the user's request (sound stays out). Log: [post-v1-light-theme-compare.md](./post-v1-light-theme-compare.md). Status: built, awaiting review.
