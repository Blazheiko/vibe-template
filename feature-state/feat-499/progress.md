# feat-499 progress

## Goal

Step feat-499 of `docs/plan/documentation-accuracy-plan.md`: make `reference/{toolchain,scripts,make,glossary}`,
`frontend/index`, `shared/index` and `landing/index` (both locales) match the code; sync the glossary with
`GLOSSARY.md` and add the terms the first-day pages link to.

## Plan

1. Re-verify each audit finding against the code.
2. Fix the pages in both locales.
3. Glossary: sync with `GLOSSARY.md`, state the source, add the first-day terms with anchors.
4. `pnpm docs:build && pnpm docs:verify`, prettier.

## Notes

- All plan findings re-verified against the code and applied:
    - Vite `^8.4.4` (toolchain, frontend stack); security overrides and their reasons in `//pnpm.overrides`;
      `CSRF_ENFORCE` is read with `reader.bool('CSRF_ENFORCE', true)` (the `env['…']` example is now
      `env['LOG_LEVEL']` in `config/logging.ts`).
    - Landing dev port `:5175` (`vite.config.ts`); en `app:build` builds the landing image too; `app:up`
      starts the landing on `:8080` (both locales); `gen-screen` takes `ARGS`.
    - Frontend: the service worker starts from the `app-start` slot (`pwaModuleStart` → `startPwa` →
      `startServiceWorker`); `main.ts` row names `errorReporter.init`; the `src/` table is short folder
      descriptions with key examples and GitHub tree links (usePagedList, useApiForm, useApiQuery,
      stores/notifications.ts, endpoints/).
    - Shared: schema domains (account, admin, mfa, notifications, passkeys); a `product` row; the test list
      (access-properties, brand-properties, mfa-properties; `feature-folders.js` is a helper, not a suite);
      the routes sample shows all its imports.
    - Landing: CSP is `default-src 'self'; script-src 'self'…` (pages carry no JS, checked by
      `build/verify-dist.ts`), plus `Cross-Origin-Opener-Policy: same-origin`.
- Glossary: GLOSSARY.md had 8 terms missing on the page (account, user profile, recovery session, mode,
  palette, dashboard, account page, scheduler job), confirmed. No `@include`: GLOSSARY.md is bold-term
  definitions with `_Avoid_` lines, the page has headings and a table, so the page states GLOSSARY.md is
  the source and follows it. New "Product language" section; new headings (anchors) for Redis,
  throttling, CSP, PWA, presence (moved from the table row), TOTP, passkey, step-up, module, template
  profile, slot; scheduler job row in the table.
- Glossary links: no first-day page linked the glossary for these terms (only bare page links in
  workflow, introduction and how-backend-works, left as is). `guide/introduction.md` (both locales)
  explained module, profile, throttling, TOTP, passkeys, CSP, presence and PWA inline without a link;
  added the glossary anchors there.
- Plan principle 6: removed feat-NNN references and history phrases from the pages in scope.

## Evidence of Completion

- `pnpm docs:build` OK, `pnpm docs:verify`: `verify-dist: all checks passed` (anchors included).
- `pnpm exec prettier --check` on the changed files: clean.
- `make check`: not run (coordinator).
