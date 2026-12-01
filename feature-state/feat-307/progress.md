# feat-307: frontend build, lint and CI hygiene

Branch: `feat/fe-build-ci-hygiene` (from main 8306f1e2) · Plan:
`docs/plan/frontend-build-ci-hygiene-plan.md` · Status: PR #977 merged into main; review fixes
on this branch (committed, not pushed; the coordinator opens the follow-up PR)

Owner decision applied: the extra e2e suites run in a separate workflow,
`.github/workflows/e2e-extra.yml` (PRs on relevant paths, nightly, dispatch; not a required check).

## What was done, per plan item

### 1. Build

1. **One browser target list.** `packages/frontend/vite.targets.ts` exports `BROWSER_TARGETS`
   (the Vite 6 floor); `vite.config.ts`, `vite.sw.config.ts` and `vite.theme-boot.ts` import it.
   Test `src/__tests__/vite-targets.spec.ts`: the list itself, the app and SW configs use it, and
   the theme-boot build passes it to `vite.build` (vite mocked, options captured).
2. **One `BUILD_TIMESTAMP` per release.** (Superseded by review fix 1/3/5 below; first version:)
   `vite.build-timestamp.ts`: `buildTimestamp()` takes
   `BUILD_TIMESTAMP` from the environment (digits only, empty = unset, otherwise a clear error)
   or `Date.now()`, as the JSON string `define` needs. Both configs use it; the `build` script
   exports `BUILD_TIMESTAMP=${BUILD_TIMESTAMP:-$(node -p 'Date.now()')}` once, before
   `run-p … && pnpm run build-sw`. Tests in `src/__tests__/build-timestamp.spec.ts` (both builds
   take the env value; a non-digit value is refused). After `pnpm --filter frontend build`:
   `"1796117336057"` in `dist/assets/index-*.js` and in `dist/service-worker.js`, the same.

### 2. e2e suite checks

1. **typecheck** runs `tsc --noEmit -p e2e-csp/tsconfig.json`; it found one error (extensionless
   import of `playwright.csp.config` under nodenext), fixed with `.js`.
2. **ESLint**: the Playwright recommended rules and the test relaxations now cover `e2e-*/**`
   (`e2e-live`, `e2e-security`, `e2e-stale-build`, `e2e-visual` added). 17 findings (1 error,
   16 warnings), all handled:
    - fixed: `toHaveCount(0)` instead of `count()` (account-profile ×3); no conditionals in tests
      (notifications: `expect(length)` instead of `if/throw`; session-revocation: `isOpen` and
      its type at module level; staff-passkey-mode: `filter` instead of `if/continue`;
      visual: per-screen `before`/`open` hooks instead of `if` in the test body);
    - local disables with the reason: `waitForTimeout` that proves nothing more happens
      (stale-chunk ×4, stale-build, sign-in-redirect, ws-close-after-logout), the env-guarded
      `test.skip` of the stale-build suite, `networkidle` in the visual check (the mock fixture
      answers every request, so idle = the screen has its data).
    - The 3 warnings left by `make check` are in `e2e/` and were there before (not widened scope).
3. **CI**: `.github/workflows/e2e-extra.yml`, jobs `security`, `csp`, `stale-build`, each with
   PostgreSQL (pgvector) and Redis services, the ci.yml browser setup (apt timeouts, cached .deb
   files, `scripts/retry.sh` installs, Chromium only), a `Database` step (`shared` build,
   `db:create`, `db:migrate`), the suite, and on failure the Playwright HTML report and traces as
   an artifact. `csp` sets `VITE_AUTH_PHONE_ENABLED`/`AUTH_PHONE_ENABLED=true` and
   `AUTH_STRICT_REGISTRATION=false` for its registration scenario; it runs both modes
   (`test:e2e:csp` = enforce then report-only). The three Playwright configs add an HTML
   reporter under `CI` (per-mode folder for CSP). actionlint 1.7.7: clean.
   Running the suites showed two had rotted while outside CI (fixed, separate commits):
    - `e2e-security`: a sign-in now lands on the dashboard, which greets by name, so the email
      is checked on `/account` (as `e2e-live/support.ts` does); after a logout in another tab
      the server closes the session's WebSocket (feat-195/209) and the page goes to the login by
      itself, so "session lost" asserts that redirect and no logout request (it used to race a
      click on the page's logout). 4/4 with `--repeat-each`.
    - `stale-build-check.sh`: the About page is a `UiReadingPage` now, so the marker for build B
      goes on the component (the old `<main class="static-view">` substitution matched nothing
      and the script stopped before the test).
      Docs: `AGENTS.md` workflow list; `documentation/{,en/}backend/testing.md` (workflow table,
      stale-build command), `backend/deployment.md` (CI/CD list), `frontend/index.md` (stale-build
      is in CI now), `reference/scripts.md` (`build`, `typecheck` rows), both locales.

### 3. `shared-components.css` and `--app-font-scale` removed

- `.btn-*` users moved to `UiButton`: `UpdateNotification.vue` (sm secondary / sm primary),
  `KnowledgeBaseArticleForm.vue` (Cancel secondary, Save primary with `loading`),
  `AdminKnowledgeBaseView.vue` row actions (sm secondary; deletes sm danger); the History
  router-link gets a local `.kb-link-action` styled like the sm secondary button.
- Other classes of the file: `.badge` was also matched by `NotificationBell`'s counter and
  `.form-field`/`.form-input` by `AdminFilterBar`; the properties they relied on are now in their
  scoped styles (visual check: admin-users and every other screen pixel-identical).
- `src/shared-components.css` and its import in `main.ts` deleted.
- The 16 remaining `calc(Npx * var(--app-font-scale, 1))` (ChunkLoadNotice, AvatarEditorModal,
  AiDisclosureBanner, UpdateNotification, MenuButton) became rem tokens: exact, since the scale
  was size/16 (12→xs, 13→sm, 14→base, 18→lg, 15→0.9375rem). `--app-font-scale` removed from
  `styles.css` and from `stores/state.ts`; `--app-font-size` stays.
- Test `src/__tests__/legacy-styles.spec.ts` (red first): no `shared-components.css`, no
  `.btn-primary/secondary/danger`, no `--app-font-scale` anywhere in `src`.

## Measurements

`/login` cold start (`check-cold-start`, gzip bytes, no `packages/frontend/.env`, same machine):

| locale | before (main 8306f1e2) | after   | change |
| ------ | ---------------------- | ------- | ------ |
| en     | 124 044                | 123 541 | −503   |
| uk     | 134 679                | 134 176 | −503   |
| pl     | 133 503                | 133 000 | −503   |

CSS 6.3 → 5.8 KB. `BUDGET_BYTES` 144 500 → 137 000 (history line added). With a local
`packages/frontend/.env` (Sentry, phone auth on) the numbers are ~380 B higher (uk 134 562),
still under the budget.

`test:visual` (64 screens; added `admin-kb`, `admin-kb-form`, `menu-font-20`,
`support-font-20`; baselines taken on main code, PNGs git-ignored and not committed):
after the change 56 identical, 8 differ, all `admin-kb` / `admin-kb-form` (light/dark ×
desktop/phone), expected: the buttons are UiButton now (row deletes are filled danger buttons,
the form's footer buttons are UiButton md). Font size 20 screens (menu, support) identical, so
the rem conversion is exact. `e2e/mock/font-scale.spec.ts` (14 and 20) passes in `test:e2e`.

## Files

- Build: `packages/frontend/vite.targets.ts` (new), `vite.build-timestamp.ts` (new),
  `vite.config.ts`, `vite.sw.config.ts`, `vite.theme-boot.ts`, `tsconfig.node.json`,
  `package.json` (`build`, `typecheck`)
- Tests: `src/__tests__/vite-targets.spec.ts` (new), `build-timestamp.spec.ts`,
  `legacy-styles.spec.ts` (new), `e2e-visual/visual.spec.ts`
- Lint: `eslint.config.ts`, `e2e-live/{account-profile,notifications,session-revocation,
sign-in-redirect,staff-passkey-mode,ws-close-after-logout}.spec.ts`,
  `e2e-security/stale-chunk.spec.ts`, `e2e-stale-build/stale-build.spec.ts`,
  `e2e-csp/csp.spec.ts`
- CI: `.github/workflows/e2e-extra.yml` (new), `playwright.{security,csp,stale-build}.config.ts`,
  `scripts/stale-build-check.sh`, `e2e-security/{csrf,service-worker}.spec.ts`
- Styles: `src/shared-components.css` (deleted), `main.ts`, `styles.css`, `stores/state.ts`,
  `components/{UpdateNotification,ChunkLoadNotice,AvatarEditorModal,AiDisclosureBanner,
MenuButton}.vue`, `components/admin/{KnowledgeBaseArticleForm,AdminFilterBar}.vue`,
  `components/notifications/NotificationBell.vue`, `views/admin/AdminKnowledgeBaseView.vue`,
  `scripts/check-cold-start-budget.mjs`
- Docs: `AGENTS.md`, `documentation/{,en/}{backend/testing,backend/deployment,frontend/index,
reference/scripts}.md`

## Evidence of Completion

- `./init.sh` on main 8306f1e2 (baseline): green.
- `make check`: green (format, typecheck incl. e2e-csp, lint 0 errors, bundle graph,
  cold start uk 134 562 B / budget 137 000, tests: frontend 129 files / 1800 tests, backend
  273 / 4001, landing 103, api-playground 115, shared and scripts node tests 0 failed).
- `pnpm --filter frontend test:e2e`: 265 passed, 4 failed — the 4 known Firefox specs that
  cannot launch in this macOS sandbox (`mobile-layout` ×2, `vue.spec`, `install-app-firefox`).
- `pnpm --filter frontend test:e2e:csp`: enforce 7 passed, report-only 7 passed (own DB
  `itvibe_template_307`; locally needs `CSRF_ALLOWED_ORIGINS=http://localhost:3000` over the dev
  `.env`'s 5173, and the phone/registration variables).
- `pnpm --filter frontend test:e2e:security`: 11 passed.
- `pnpm --filter frontend test:e2e:stale-build`: 1 passed.
- `pnpm --filter frontend test:e2e:live` (touched by the lint fixes): 46 passed, 1 failed —
  `account-profile` "a name with markup…": the shared local `vibe_e2e_live` DB has 479 accounts
  and the admin list loads 100, so the seeded user is not on the page (local data, fails before
  the changed lines; CI starts from an empty DB).
- `pnpm docs:build && pnpm docs:verify`: passed.
- actionlint 1.7.7 on `e2e-extra.yml`: no findings.
- Build check: one `BUILD_TIMESTAMP` in the app bundle and `service-worker.js` (see 1.2).
- CI to confirm after push: `quality`, `e2e`, `e2e-live`, `test-pg`, `test-redis`, `docs` and
  the new `e2e-extra` jobs (`security`, `csp`, `stale-build`).

Golden path checked by eye: the after-screenshots of the knowledge base list and edit form
(light desktop and phone); every other screen compared pixel for pixel against the baseline.

## Notes for next session

- `feature_list.json` still says `not-started` for feat-307 on main: the flip to `in_progress` /
  `review` is a separate PR (not made here, nothing pushed).
- The first run of `e2e-extra.yml` is the real test of the workflow (no local runner). Things to
  watch: the three jobs share the `playwright-chromium-*` and `apt-e2e-chromium-*` cache keys
  (a parallel save only warns), and the CSP job's environment for the registration scenario.
- `UiModal` content has no inner padding on the knowledge base form (seen in the before and
  after screenshots, not changed here).

## Review fixes (PR #977 review, after its merge)

1. **Millisecond epoch only.** `BUILD_TIMESTAMP` must be 13 digits; a 10-digit value gets
   "looks like seconds: it must be milliseconds…", anything else "must be a millisecond epoch".
2. **The mark no longer depends on the `build` script.** The app build (plugin
   `buildTimestamp()` in `vite.config.ts`) takes the env value or the build time;
   `vite.build-meta.ts` writes it to `build-meta.json` (`buildTimestamp`); `vite.sw.config.ts`
   (plugin `workerBuildTimestamp()`) reads it from `dist/build-meta.json` and stops with "build
   the app first" when there is none. The `build` script is back to
   `run-p type-check "build-only {@}" -- && pnpm run build-sw`. Chosen over building the worker
   from the app's `closeBundle`: every other `vite build` of `vite.config.ts` (the e2e mock,
   visual and Sentry builds, the in-memory cold-start and bundle-graph checks) would then get a
   service worker it never had, and a registered worker would bypass the mocked `page.route`.
   Docs: `reference/scripts.md` (`build`, `build-sw`), `frontend/index.md`, `backend/deployment.md`
   (`build-meta.json` field), both locales.
3. `stale-build-check.sh` unsets `BUILD_TIMESTAMP`, so builds A and B have their own marks.
4. **Validated only by a build.** Outside a build (dev server, vitest) a stray value is reported
   with `console.warn` and the time is used (`BUILD_TIMESTAMP=abc vitest` → warning, tests pass).
   Tests: `src/__tests__/build-timestamp.spec.ts` (13, red first): env value, build time, the
   three refusals, the serve-mode warning, `build-meta.json` carrying the mark, the worker reading
   it / failing without an app build / refusing seconds / needing nothing outside a build.
5. **csrf "session lost" clicks logout again and asserts one request.** Made deterministic with
   `holdNewsOfTheSession(page)`: until the page's own first mutation after `cut()` is answered,
   the server's WebSocket messages and close are held back (`routeWebSocket`, own `onClose`) and
   GET `/api/…` reads wait (the menu loads counts as it opens; their 401 used to send the page to
   the login before the click); then the held reads go on. `pendingApiRequests(page)` waits for
   the account page's requests before the session ends (a still-loading `/account/passkeys`
   answered 401). 4/4 with `--repeat-each 4`.
6. **`e2e-extra.yml` is one matrix job** (`suite`: security, csp, stale-build; per-suite
   timeout, `VITE_AUTH_PHONE_ENABLED`/`AUTH_PHONE_ENABLED`/`AUTH_STRICT_REGISTRATION`, artifact
   paths; `fail-fast: false`; job names stay `security`/`csp`/`stale-build`). actionlint clean.
7. The Database step no longer builds `shared` (`db:create` + `db:migrate` ran fine with
   `shared/dist` moved away; the suite's `prod-local.sh` builds it once).
8. `src/__tests__/source-files.ts` (`SRC`, `sourceFiles`, `filesMatching`) is shared by
   `design-tokens.spec.ts` and `legacy-styles.spec.ts`; the `--app-font-scale` check is only in
   `legacy-styles.spec.ts`.
9. **Update toast on a phone:** below 768px its buttons stack, take the full width and are at
   least 2.75rem tall (`font-size-md`). New `e2e/mock/update-notification.spec.ts` fakes a
   controlling service worker that announces a newer release and measures the buttons (phone:
   width = actions width, height ≥ 44; desktop: small); the phone test was red first.
10. `vite-targets.spec.ts` keeps only the identity checks.

### Evidence (review fixes, after merging origin/main)

- `make check`: green (frontend 129 files / 1807 tests, backend 273 files, landing 103,
  api-playground 115; lint 0 errors, the 3 old `e2e/` warnings; cold start uk 131.4 KB with a
  local `.env`, budget 133.8 KB).
- `test:e2e:security` 11 passed; `test:e2e:csp` enforce 7 + report-only 7 passed (own DB
  `itvibe_template_307`); `test:e2e:stale-build` 1 passed; `test:e2e` 267 passed, 4 failed (the
  known Firefox launch failures).
- `pnpm --filter frontend build`: `"1796120875156"` in `index-*.js`, `service-worker.js` and
  `build-meta.json`; `build-only` + `build-sw` likewise (`"1796119747694"`);
  `BUILD_TIMESTAMP=1764585600 vite build` stops with the seconds message.
- `pnpm docs:build && pnpm docs:verify`: passed. actionlint 1.7.7: clean.
- Local leftover: database `itvibe_template_307_nodist` (made to check the Database step without
  `shared/dist`), safe to drop.
