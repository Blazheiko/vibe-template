# feat-302 — Self-host Inter, CSP and offline fonts

Branch `ui-polish/feat-302` (integration branch `feat/ui-polish`). Plan: `docs/plan/ui-polish-plan.md`,
section `### feat-302`, decision Р12.

## State

Implementation complete; all checks below green. Ready for review.

## What was done

1. **Self-hosted Inter (Р12).** Three variable `wght` woff2 subsets with stable names in
   `packages/frontend/public/fonts/`: `inter-var-latin.woff2`, `inter-var-latin-ext.woff2`,
   `inter-var-cyrillic.woff2`. Source: `@fontsource-variable/inter@5.3.0` from npm (Inter by
   rsms, Google Fonts build v20), tarball integrity checked; not added as a dependency.
   Source, version, integrity, sizes, update steps in `public/fonts/README.md`; the OFL 1.1 text
   in `public/fonts/OFL.txt` (the repo keeps no central third-party notices file).
   `@font-face` with `unicode-range` and `font-display: swap` at the top of `src/styles.css`;
   the Google Fonts `<link>`/preconnects removed from `index.html`.
2. **Offline.** The fonts are in `PRECACHE_FILES`; `/fonts/` is served cache-first
   (`sw-request-policy.ts`). Found and fixed a pre-existing bug on the way: the worker build
   defined `BUILD_TIMESTAMP` as a number, `activate` compared it with the string names from
   `caches.keys()`, took its own cache for an old one and deleted the whole precache. Now the
   define is a string (`vite.sw.config.ts`), so precaching actually works.
3. **CSP.** `style-src`/`style-src-elem` lose `https://fonts.googleapis.com`, `font-src` loses
   `https://fonts.gstatic.com` (`packages/backend/src/vendor/utils/network/csp.ts`). Docs updated
   in both locales: `backend/security.md`, `backend/deployment.md` (nginx example),
   `backend/caching-etag.md` (precache list, cache-first prefixes).
4. **Tests.**
    - `csp.spec.ts` (backend unit): the document policy has `font-src 'self' data:` and no Google
      Fonts hosts.
    - `service-worker-fetch.spec.ts`: every font url in `styles.css` exists in `public/fonts/`
      and is in `PRECACHE_FILES`.
    - `sw-request-policy.spec.ts`: `/fonts/…` is cache-first.
    - `e2e-csp/csp.spec.ts`: Inter's Latin and Cyrillic faces really load (the old
      `document.fonts.check` was true for an unregistered family too), and again after
      `setOffline(true)` from the service worker cache.
    - `e2e-visual`: no longer aborts Google Fonts requests; Inter is local and stable.

## Files touched

- `packages/frontend/public/fonts/` (new: 3 × woff2, `README.md`, `OFL.txt`)
- `packages/frontend/src/styles.css`, `packages/frontend/index.html`
- `packages/frontend/src/utils/sw-precache.ts`, `packages/frontend/src/utils/sw-request-policy.ts`
- `packages/frontend/vite.sw.config.ts`
- `packages/frontend/src/utils/__tests__/service-worker-fetch.spec.ts`,
  `packages/frontend/src/utils/__tests__/sw-request-policy.spec.ts`
- `packages/frontend/e2e-csp/csp.spec.ts`, `packages/frontend/e2e-visual/visual.spec.ts`,
  `packages/frontend/playwright.visual.config.ts`
- `packages/backend/src/vendor/utils/network/csp.ts`, `csp.spec.ts`
- `documentation/{,en/}backend/{security,deployment,caching-etag}.md`

## Font weight (measured separately: `check-cold-start` counts only .js and .css)

| File                        | Bytes  |
| --------------------------- | ------ |
| `inter-var-latin.woff2`     | 48 256 |
| `inter-var-latin-ext.woff2` | 85 068 |
| `inter-var-cyrillic.woff2`  | 18 748 |

An English page downloads `latin` only (47.1 KB); a Ukrainian page `latin` + `cyrillic`
(65.4 KB); Polish adds `latin-ext`. All weights 100–900 come from the one variable file per
subset (before: four static weights per subset from Google Fonts). The service worker precaches
all three (152 072 B) once per build.

## Evidence of Completion

- `./init.sh` (install + `make check` + build): exit 0. Tests: frontend 96 files / 1144 passed,
  backend 273 files / 3990 passed, landing 103 passed, api-playground 115 passed.
- `check-cold-start` /login, heaviest locale (uk), gzip: before 138.2 KB, after 138.5 KB
  (+0.3 KB, the `@font-face` CSS), budget 141.1 KB.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- `pnpm --filter frontend test:e2e:csp`: enforce 7 passed, report-only 7 passed. Before the
  worker fix the offline-font check failed (cyrillic subset 503 offline: precache deleted).
- `pnpm --filter frontend test:e2e`: 161 passed, 4 failed. All 4 are `[firefox]`
  `browserType.launch` timeouts (`sandbox_extension_issue_file_to_process … Operation not
permitted`): Firefox cannot start in this agent sandbox; every Chromium and mock spec passed.
- `test:visual`: baselines taken on the base versions of `styles.css`, `index.html` and
  `visual.spec.ts` (system font, Google Fonts aborted), then compared with feat-302: 28 of 28
  screenshots differ by 1–3 % of pixels, all of it glyph shapes and line breaks from the switch
  to Inter (checked the diff images; no layout, colour or component change). Expected: the old
  run deliberately rendered the system font. PNGs not committed.

Local environment notes for `test:e2e:csp` (git-ignored files, not part of the change): it needs
`packages/backend/.env` and `packages/frontend/.env` (`VITE_AUTH_PHONE_ENABLED=true`, the spec
clicks "Continue with email"), `CSRF_ALLOWED_ORIGINS` including `http://localhost:3000`, and a
migrated database.

## Manual golden path

Covered by `test:e2e:csp` against the production build served by the backend: the page renders
in Inter loaded from `/fonts/` with no CSP violation; after the worker installs and the browser
goes offline, the reloaded page still renders Inter (Latin and Cyrillic) from the cache.

## Notes for Next Session

None; merge into `feat/ui-polish`.
