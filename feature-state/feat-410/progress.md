# feat-410 — pwa module

Task list: docs/plan/template-simplification-f4-tasks.md (feat-410).

## State

- Done 2026-12-10. `modules/pwa/module.json`; frontend entry `src/modules/pwa/index.ts` in `app-start` and
  `menu-actions`; the service worker, its manager, the install prompt and the Apple dialog stay where they are
  (manifest files). `push.requires = ["pwa"]`: the subscription needs the registered worker, and its push /
  notification-click handlers live in the worker file of `pwa`. `full` += pwa. Probe: `dist/service-worker.js`.
- Base stays: `manifest.json`, icons, splash, PWA meta of `index.html`, `app-type`, the update toast (the API client
  also emits `update_available`), `/service-worker.js` handling of the static server.
- Cold start /login grew to 139.0 KB of 140.6 KB (the install item's composable is imported by `main.ts` through the
  module entry); within budget.
- The row and this file were added after the code (the branch started from the feat-409 branch).

## Evidence of Completion

- `make check`: exit 0 — backend 4288, frontend 2055, shared 171, api-playground 129, landing 103,
  documentation 34, scripts 231.
- `make test-pg`: 79 files, 740 passed, 0 skipped. `make test-redis`: 23 files, 257 passed, 0 skipped.
- `pnpm --filter frontend test:e2e`: 371 passed (Chromium, incl. install-app and update-notification); 82 Firefox
  tests cannot launch locally.
- `pnpm docs:build && pnpm docs:verify`: passed.
- `strip pwa && add pwa` byte for byte; `strip push` before `pwa` (scripts/modules.test.mjs).
- Golden path (`profiles.sh` locally): base — no `service-worker.js`, no Sentry chunk, module routes 404, MFA sign-in;
  full — `service-worker.js` found; base + `template:add ai oauth push pwa sentry support` — `requires` refused (now
  also `push` without `pwa`), schema catalog identical.
- profiles.yml: run 48578910872 green on attempt 3 (attempts 1-2: Redis timing tests on GitHub runners).
