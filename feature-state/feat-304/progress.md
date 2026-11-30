# feat-304 — First frame without a mode or palette flash

Branch `ui-polish/feat-304` (integration branch `feat/ui-polish`). Plan:
`docs/plan/ui-polish-plan.md` § feat-304, decision Р14.

## State

Implementation complete; all tasks of the plan done.

1. `src/utils/preference-keys.ts` (new): the localStorage keys (`DEVICE_KEYS`,
   `ACCOUNT_POINTER_KEY`, `accountCacheKey`), `readStorage` and the value guards
   (`themeOrNull`, `colorThemeOrNull`, `fontSizeOrNull`). `stores/state.ts` imports them (and
   re-exports the old names); `src/theme-boot.ts` (new) uses the same module.
2. `src/theme-boot.ts`: `applyFirstFrame()` reads the account cache named by `prefs:current`,
   else the device keys, and sets only `data-theme`, `dark-theme` (system mode while no mode is
   chosen) and `font-size` on `<html>`. Unknown values or a throwing localStorage leave the HTML
   defaults (`ocean`, light).
3. `vite.theme-boot.ts` (new plugin, pattern of `vite.product.ts`): builds the IIFE in memory with
   Vite's `build` (`write: false`, virtual entry, `treeshake.moduleSideEffects` only for the
   entry so `shared/enums` does not bring its language tables), serves it in `vite dev`
   (`configureServer`), emits it in the build (`generateBundle` → `emitFile`), and injects
   `<script src="/theme-boot.js">` with `head-prepend` (not a `pre` hook: Vite would warn about
   a non-module script). 1 141 B, 587 B gzip. Not a Rollup entry.
4. `theme-boot.js` is in `GENERATED_PUBLIC_FILES` (`vite.product.ts`) and `PRECACHE_FILES`;
   `sw-request-policy.ts` serves `/theme-boot.js` cache-first (a classic script outside
   `/assets/` would otherwise bypass the SW and the precached copy would never be used offline).
5. Cold start: `cold-start-budget.mjs` gets `classicScripts(html)`; `coldStartFiles(..., scripts)`
   returns them per locale; `check-cold-start-budget.mjs` reads the built `index.html`, adds the
   gzip of each classic script to every locale, and fails if `/theme-boot.js` is not loaded or
   not in the build. Budget unchanged (144 500 B).
6. Docs: `documentation/{,en/}frontend/index.md` — "First frame" bullet and the cold-start
   paragraph.

## Files

- frontend: `index.html` (comment only), `vite.config.ts`, `vite.theme-boot.ts` (new),
  `vite.product.ts`, `tsconfig.node.json`, `src/theme-boot.ts` (new),
  `src/utils/preference-keys.ts` (new), `src/stores/state.ts`, `src/utils/sw-precache.ts`,
  `src/utils/sw-request-policy.ts`, `scripts/cold-start-budget.mjs`,
  `scripts/check-cold-start-budget.mjs`
- tests: `src/__tests__/theme-boot.spec.ts` (new), `src/__tests__/vite-theme-boot.spec.ts` (new),
  `src/utils/__tests__/sw-request-policy.spec.ts`, `scripts/__tests__/cold-start-budget.spec.mjs`,
  `e2e/mock/first-frame.spec.ts` (new)
- docs: `documentation/frontend/index.md`, `documentation/en/frontend/index.md`

## Evidence of Completion

- `./init.sh` baseline on `c8ba1bf9`: green.
- `make check` (after merging `origin/feat/ui-polish` at `3f41a06c`, feat-305 included): exit 0.
  frontend 1396 passed, backend 3990, landing 103, api-playground 115, shared 162/0 fail,
  documentation 26/0 fail.
- Cold start `/login` (gzip, `check-cold-start-budget`):
    - before (base `c8ba1bf9`): en 132 553, uk 142 607, pl 141 536 B;
    - after (feat-304 alone): en 133 141, uk 143 195, pl 142 124 B (+588 B = `theme-boot.js`);
    - after merge with feat-305: en 133 532, uk 143 586, pl 142 515 B; budget 144 500 B.
- Unit: `theme-boot.spec.ts` 8 passed (the store writes, the script reads: account rose+dark+18,
  device prefs, after sign-out, system dark, equal to the store's own first frame, no prefs,
  unknown values / broken JSON, throwing localStorage); `vite-theme-boot.spec.ts` 1 passed (classic
  script, < 700 B gzip, runs in a bare VM context); `service-worker-fetch.spec.ts` green.
- `pnpm --filter frontend test:e2e` (pre-merge): 183 passed, 4 failed — the 4 known Firefox specs
  that cannot launch on this machine (`mobile-layout` ×2, `vue.spec`, `install-app-firefox`).
  `e2e/mock/first-frame.spec.ts` 4 passed: rose + dark with the entry chunk held; ocean without
  prefs; ocean for unknown values; ocean/light while `/theme-boot.js` itself is held (the check
  fails without the script).
- `test:e2e:csp` (pre-merge): enforce 7 passed, report-only 7 passed (env: own `.env` copies,
  DB `itvibe_template_feat302`, `AUTH_PHONE_ENABLED=true AUTH_STRICT_REGISTRATION=false`).
- After the merge: `playwright test --project=mock --project=chromium` 172 passed, 1 failed
  (`install-app-firefox`, the known Firefox launch failure); `test:e2e:csp` enforce 7 passed,
  report-only 7 passed (the first post-merge run timed out once waiting for the WebSocket in
  `csp.spec.ts:86`, the rerun was green; unrelated to this ticket).
- `pnpm docs:build && pnpm docs:verify`: green.
- Manual: `vite --port 5391` → `GET /theme-boot.js` 200 `text/javascript`, 1 141 B; dev
  `index.html` starts `<head>` with the script tag. `vite build` writes `dist/theme-boot.js`.
- `test:visual`: not run; the ticket changes no pixels after the first frame (the store applied
  the same attributes before).
