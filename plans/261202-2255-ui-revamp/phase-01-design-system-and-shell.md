---
phase: 1
title: "Design system and shell"
status: in-progress
priority: P2
effort: "1d"
dependencies: []
---

# Phase 1: Design system and shell

## Overview
New tokens, fonts, primitives, chart theme and the app shell (left rail + top strip) wrapped around the existing pages, so the whole dashboard changes look immediately while old pages keep working.

## Requirements
- Functional: tokens (obsidian surfaces, champagne accent, semantic colours incl. copper veto), type scale (serif display, sans body, mono numerals/labels), primitives (Panel, Chip, Button, Dialog, Stat, Meter), left rail (Home, Pairs, Positions, Log, Gate; engine pill; env badge; fox slot reserved), top strip placeholder for the scrubber, LIVE shown as a red frame + badge.
- Non-functional: fonts self-hosted; contrast >= 4.5:1 for text; focus-visible ring in champagne; reduced-motion safe; no new heavy dependency.

## Architecture
- `src/web/styles.css`: `@theme` tokens only (colours, radii, shadows, font stacks, motion durations/easings). Components never use raw hex.
- Fonts: one display serif, one body sans, one mono (pick after viewing real samples: Uizze kits Hedvig Brand / Hyacinth / Martian Signal vs Fontsource Geist, JetBrains Mono). Files under `src/web/fonts/` or Fontsource packages, `font-display: swap`.
- Shell: `components/shell/app-shell.tsx` (grid: rail 64/220px collapsible + content), `rail.tsx`, `top-strip.tsx`. Routing stays hash based; `HeaderBar` responsibilities (env badge/switch, engine controls, equity, dots) move into rail/top strip components that reuse the current `engine-controls`, `env-switch`, `confirm-dialog`.
- Chart theme: `lib/chart-theme.ts` exports colours read from tokens (CSS variables resolved once) for `pair-chart` and `equity-chart`.

## Related Code Files
- Modify: `src/web/styles.css`, `src/web/app.tsx`, `src/web/components/ui.tsx`, `header-bar.tsx` (split), `pair-chart.tsx`, `equity-chart.tsx`, `login-form.tsx`, `index.html` (title/meta), `package.json` (font packages if Fontsource)
- Create: `src/web/components/shell/{app-shell,rail,top-strip}.tsx`, `src/web/lib/chart-theme.ts`, `src/web/components/stat.tsx`, `src/web/components/meter.tsx`
- Delete: none (HeaderBar removed once rail covers it)

## Implementation Steps
1. Load `frontend-design`; view 2-3 font pairings rendered with real numbers/labels; choose fonts; add self-hosted files; verify CSP in the built app.
2. Write tokens in `@theme`; map semantic classes (`text-long`, `bg-veto/15`, ...) so existing components recolour without edits; add copper `veto`, champagne `accent`.
3. Rework primitives in `ui.tsx` (+ Stat, Meter) to the new look: thin 1px borders, soft champagne glow on hover/active, mono labels.
4. Build rail + top strip + shell; move env badge/switch, engine pill/Pause/Resume/Kill, equity and status dots; keep every confirmation dialog behaviour.
5. Retheme charts through `chart-theme.ts`; keep incremental `series.update` logic untouched.
6. Restyle login page.
7. Screenshots 1440/1024/390 of every existing page (scratch DB seeded for candidates); fix contrast or overflow issues.

## Success Criteria
- [ ] All five existing pages render in the new look with no raw hex outside `@theme`.
- [ ] LIVE environment: red frame + badge visible on every page (verified with a forced live status in the scratch server).
- [ ] Kill still needs typing KILL; env switch still shows blocked reasons.
- [ ] `npm run typecheck`, `npm test`, `npm run build` clean; no external font/CDN request in the network log.

## Risk Assessment
- Font licensing/hosting: use OFL/fontsource or the Uizze kit (license recorded); keep licence files in the repo.
- Token rename breaking pages: keep old class names mapped for this phase; remove in phase 4.
- Shell layout regressions at 1024px: check rail collapses to icons.

## Build log (2026-12-02)
Built and checked in headless Chrome against a scratch server (EXECUTION=1, scratch DB seeded with one synthetic cycle; real DB untouched). typecheck, 318 tests and build clean.
- Fonts (self-hosted via Fontsource, no external request seen in the network log): Instrument Serif (display), Geist Variable (body), Geist Mono Variable (numbers and labels). Chosen over the Uizze kits for licence simplicity (OFL) and zero manual file handling.
- Tokens in `@theme` (obsidian surfaces, champagne accent, copper veto, coral short, long green); contrast computed: ink/mute/faint/accent/long/short/veto all >= 4.6:1 on bg, panel and raised (faint raised from #6b6e77 to #80838c after a 3.6:1 result). `reject` (#626874, 3.3:1) is used only for dots and bars, never for text.
- Shell: left rail (icons only below `lg`), top strip with title, scrubber slot (`#scrubber-slot`, used in phase 2), equity, engine controls, env switch; LIVE = 3px inset red frame + badge. HeaderBar removed. Charts and markers read colours from tokens (`lib/chart-theme.ts`).
- Verified: LIVE frame (simulated by overriding `/api/status` in the page), 1440 and 1024 layouts, fonts loaded.
- Known and deferred to phase 2/6: at 390px the old funnel tiles and top strip overflow by about 5px (those components are replaced in phase 2, phone layout is phase 6). Old pages keep their previous inner layout; only colours, fonts and the shell changed.
- Correction (2026-12-02): the FIL-USDT-SWAP short of 14636 contracts seen on the demo account was NOT external. The user's own server (EXECUTION on, engine running) opened it at 2026-12-01 18:00 UTC after the AI gate approved it at half size; see the phase 4 build log. The first QA note calling it external was wrong because the scratch database had no trade rows.
