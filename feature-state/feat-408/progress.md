# feat-408 — base ports for the sentry, pwa and themes modules

Task list: docs/plan/template-simplification-f4-tasks.md (feat-408).

## State

- Done 2026-12-10. Backend: error-reporter port `app/services/observability/error-reporter.ts` (slot
  `error-reporters`; logger `reportStream`, scheduler `reporter`, response validation, process
  handlers), `bootstrap` slot first in `src/index.ts`. Frontend: `utils/error-reporter.ts`
  (`error-reporters`), `app-start` in `main.ts` (temporary entry `utils/pwa-start.ts`),
  `menu-actions` in `menu-items.ts` (`usePwaMenuAction`), `palettes` in `utils/palettes.ts`
  (`drawnPalette` in the store and theme-boot; picker hidden with one palette), `dashboard-cards`
  (the support card is now an entry of `support`: no 404 card in `base`). Build probes
  `{ build, text? }` in `profile-sign-in.mjs`. Temporary sentry/pwa/themes entries under the
  anchors until feat-409…411.
- `utils/sentry-payload-summary.ts` renamed `utils/ws-validation-report.ts` (it reports through the port).

## Evidence of Completion

- Baseline `./init.sh`: exit 0 (backend 4284, frontend 2045, shared 171, api-playground 129,
  landing 103, documentation 34, scripts 231).
- `make check`: exit 0 — backend 4288, frontend 2055, shared 171, api-playground 129, landing 103,
  documentation 34, scripts 231; cold start /login 137.0 KB of 140.6 KB. (A first run hit an
  ESLint heap OOM on a loaded machine; the rerun was clean.)
- `make test-pg`: 79 files, 740 passed, 0 skipped. `make test-redis`: 23 files, 257 passed, 0 skipped.
- `pnpm --filter frontend test:e2e`: 371 passed (Chromium); 82 Firefox tests cannot launch the
  browser locally (known, owner decision).
- `pnpm docs:build && pnpm docs:verify`: passed.
- profiles.yml: run 48568502862 green on attempt 6 (attempts 1-5: Redis timing tests of the base + template:add job, also failing on dev run 48579023041).

## Notes for Next Session

- Another project on this machine uses the e2e ports 4174/4175/5173: wait for them to be free
  before `test:e2e` (otherwise Playwright reuses a foreign dev server on 5173).
