# feat-409 — sentry module

Task list: docs/plan/template-simplification-f4-tasks.md (feat-409).

## State

- Done 2026-12-10. `modules/sentry/module.json`; backend entries `app/modules/sentry/{error-reporter,bootstrap,config}.ts`
  (the Sentry config check moved from the base list into the `config` slot; `src/sentry-bootstrap.ts` became
  `app/modules/sentry/bootstrap.ts` in the `bootstrap` slot); frontend `src/modules/sentry/` in `error-reporters`.
  `full` += sentry. Probe: the SDK chunk in the frontend build.
- The row and this file were added after the code (the branch started from the feat-408 branch before it merged).
- Fixed on the way (found by the local golden path): `template:add` of a module without tables wrote no manifest
  for it (`moduleMigrations` skipped the module entirely); the script test now asserts every manifest is there.

## Evidence of Completion

- `make check`: exit 0 — backend 4288, frontend 2055, shared 171, api-playground 129, landing 103,
  documentation 34, scripts 231; cold start /login 137.0 KB of 140.6 KB.
- `make test-pg`: 79 files, 740 passed, 0 skipped. `make test-redis`: 23 files, 257 passed, 0 skipped.
- `pnpm --filter frontend test:e2e`: 370 passed, incl. the `sentry` project (Chromium); 1 flaky
  (`notifications.spec.ts` "mark all as read": element detached; 3/3 green on rerun); 82 Firefox tests cannot launch.
- `pnpm docs:build && pnpm docs:verify`: passed.
- `strip sentry && add sentry` byte for byte (scripts/modules.test.mjs).
- Golden path (`profiles.sh` locally, own containers, removed): base — MFA sign-in, every module route 404, no Sentry
  chunk, no `vector`; full — every module route 200, Sentry chunk found, `vector`; base + `template:add ai oauth push
sentry support` — `requires` refused, image swap with the volume kept, demo admin kept, seed idempotent, schema
  catalog identical (422 = 422).
- profiles.yml: run 48576193402 green on attempt 8 (attempts 1-7: Redis timing tests on GitHub runners, csrf-bootstrap / logout-all / scheduler-state; the same fail dev run 48579023041).
