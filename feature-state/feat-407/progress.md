# feat-407 — push module

Task list: docs/plan/template-simplification-f4-tasks.md (feat-407).

## State

- Done 2026-12-10. `modules/push/module.json`; backend entries `app/modules/push/{routes,ports,config}.ts`
  (the push config check moved into the `config` slot), tables in `database/modules/push.ts`;
  frontend `src/modules/push/` (slots `session-hooks`, `session-reset`, `account-settings`,
  `notification-channels`). `full` = ai, support, oauth, push.
- Migrations: push DDL out of `…_init` and `…_notification_center`; new
  `20261210121522_push_module`; ADR 0008 addendum.
- Fixed on the way: NotificationPreferences filtered the channels on load only, not the matrix of
  an update answer.
- `useSessionLifecycle(modules?)`: the base spec passes its own modules; the slot lists are
  functions so a project with every module stripped stays prettier-stable (the first CI run failed
  on it: `modules?.resets ?? [ /* empty */ ]` is reformatted by Prettier).
- The scripts README row of `generate-vapid-keys.ts` is not an edit (the project rename realigns
  that table); it is listed in `inBase`.

## Evidence of Completion

- Baseline `./init.sh`: exit 0 (backend 4279, frontend 2041).
- Schema of a fresh DB after the new chain = before (pg_dump, normalised); drift clean.
- `make check`: exit 0 — backend 4284, frontend 2045, shared 171, api-playground 129, landing 103,
  documentation 34, scripts 231.
- `make test-pg`: 79 files, 740 passed, 0 skipped. `make test-redis`: 23 files, 257 passed, 0 skipped.
- `pnpm --filter frontend test:e2e`: 370 passed (Chromium); 82 Firefox tests cannot launch locally.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path (`profiles.sh` locally, own containers, removed): base — MFA sign-in, every module
  route 404 incl. `push-subscriptions`, no `vector`; full — every module route 200 (0 push
  subscriptions); base + `template:add ai oauth push support` — requires refusal, image swap with
  the volume kept, demo admin kept, seed idempotent, schema catalog identical (422 = 422).
- profiles.yml: see the PR.

## Notes for Next Session

- The Redis suite of the generated projects flaked on GitHub runners in most runs of feat-406 and
  feat-407 (csrf-bootstrap key counts, redis-lease, logout-all); reruns pass.
