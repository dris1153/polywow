# Code Standards

- TypeScript strict (`noUncheckedIndexedAccess`), ESM, no `.js` import suffixes (bundler resolution; server runs via `tsx`).
- kebab-case file names that describe purpose; code files under ~200 lines, split when larger.
- Tests next to source: `*.test.ts` (Vitest). Real code paths only: no mocks of the code under test, no fake data to pass a build.
- Check before commit: `npm run typecheck`, `npm test`. Never commit `.env*` (only `.env.example`).
- Comments only for non-obvious why (constraints, protocol quirks, safety).
- UI: Tailwind v4; global base rule gives interactive elements `cursor: pointer` (`src/web/styles.css`).
- Errors from external APIs must never leak secrets; redact headers before logging.
