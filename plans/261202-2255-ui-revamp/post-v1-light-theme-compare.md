# Post-v1: light theme and compare two sides

Decisions (user): compare covers both two pairs and two cycles in one view; theme is Auto (system) with an Auto/Dark/Light switch.

## Build log (2026-12-02)
Checked in headless Chrome against a scratch server over a copy of the real database. typecheck, 359 tests (7 new for compare, theme and commands) and build clean; every file under 200 lines.

### Light theme
- `lib/theme.ts`: preference `auto | dark | light` in localStorage (in-memory fallback), applied as `data-theme` on `<html>` before the first render (`initTheme` in `main.tsx`); Auto follows `prefers-color-scheme` live. Light tokens are a block in `styles.css` (warm paper, same champagne darkened to stay readable); text tokens measure 4.5-15.7:1 against bg and panel (ink 15.7, mute 6.2, faint 5.0, accent 4.6, long 4.5, short 4.8, veto 4.9). Native controls follow through `color-scheme`.
- Charts read their colours once, so `chartTheme()` is reset on a switch and the app shell is remounted by theme (`key`), which keeps the URL state but drops local component state such as typed filters. The two hard-coded chart colours (EMA50, RSI) became tokens with a light variant. The fox keeps fixed cream/dark features so it reads in both themes.
- Switch: rail footer, More sheet, and palette commands ("Use the light theme", etc.). QA: switching via the rail changed `data-theme` and the stored value; Auto followed an emulated system change both ways; all five pages and the login were checked in light; no console errors.

### Compare two sides
- Route `#/compare?a=PAIR&ac=CYCLE&b=PAIR&bc=CYCLE` (a missing cycle means the latest), so a comparison is a shareable link. Each side picks a pair and a cycle; changing the cycle with the same pair compares over time, changing the pair compares two pairs, both at once also works.
- Stage-by-stage table (the same trace as the dossier): outcome, reason and value-against-threshold per side; rows that differ are tinted, the first divergence is marked and named in the header line; "Swap sides". `lib/compare.ts` is pure and tested (URL parsing, diff, one side reaching a stage the other did not).
- Entry points: rail item "Compare", a Compare link in the pair dossier (carries the pair and, when browsing a past cycle, that cycle), the palette, and the phone More sheet. QA: empty state, two pairs (AAVE vs 1INCH: first differ at Liquidity), same pair across two cycles (BTC latest vs oldest: first differ at Regime), pickers update the URL, swap works, no overflow at 390 in light.
- Not done: comparing prices or charts side by side (the trace is the comparison); more than two sides; the sound option was dropped by the user.
