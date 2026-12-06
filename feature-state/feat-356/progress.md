# feat-356 progress

The `mock-webkit` specs (feat-350 `SCROLL_SPECS`) are flaky in every CI run; in release #1143
`admin-tables › every admin table has the same density` failed all three tries. Branch
`fix/feat-356-webkit-block-sw` from `origin/dev` @ `a4ce711e`, registry #1147.

## Diagnosis

- CI run 47693108569 (first attempt), trace of the failed retry: the test opens `/admin/users`,
  then `page.goto('/admin/history-online')`. On the second load WebKit answers the cached chunks
  in ~1 ms but leaves `AdminHistoryOnlineView-*.js`, five CSS files and `service-worker.js`
  without a response (`-1`); the route component never loads, `main table td` never appears.
  The console shows `[SW] Registration failed: SecurityError: Script
http://localhost:4174/service-worker.js load failed` on the first page.
- Other failures of the same shape across runs 47689772050, 47690908358, 47693108569: no
  `app-header`, `page.evaluate` timing out, no `#sessions`, no `mfa-totp-state`: a page that never
  renders, always after a second navigation.
- Reproduced in `mcr.microsoft.com/playwright:v1.64.1-noble` (Docker) with WebKit against
  `dist-e2e-mock`: `admin-tables --repeat-each 10` 15 failed / 35 passed (2.9 min);
  with `serviceWorkers: 'block'` 50 passed (43 s).

## Current state

Done; ready for review.

- `playwright.config.ts`: the `mock-webkit` project uses `serviceWorkers: 'block'`. No spec in
  `SCROLL_SPECS` uses the service worker; Chromium and Firefox mock projects are unchanged.

## Evidence of Completion

- Linux Playwright image, WebKit, service worker blocked: page-scroll, app-header,
  account-layout, admin-tables, admin-staff-mfa, modal-scroll-lock, print `--repeat-each 5`:
  365 passed, 0 failed, 0 flaky.
- `ci.yml` on the branch, run 47699999784: `e2e` 451 passed, no `mock-webkit` failure or retry;
  1 flaky outside this project (`[webkit] mobile-layout.spec.ts` against the preview server);
  `e2e-live` green; `quality` red only on Prettier in this file, fixed in the next commit.
- `make check` exit 0: backend 4171 tests, frontend 2017, api-playground 129, landing 103,
  shared 168, documentation 26, scripts 140; `/login` 136.4 KB (uk), budget 136.7 KB.
- `ci.yml` on the branch, run https://github.com/Blazheiko/vibe-template/actions/runs/47700953194
  green: `quality`, `e2e` 451 passed with no `mock-webkit` failure or retry (1 flaky outside it:
  `[mock] install-app-webkit.spec.ts`, a Chromium test of the Safari install dialog),
  `e2e-live`.
