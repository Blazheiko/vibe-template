# feat-431 progress

PR 3 of `docs/plan/backend-app-vendor-split-tasks.md` (step C): the error-reporter port, the
scheduler-engine utilities and the two indirect paths.

## State

Done; evidence below.

## Decisions

- Port: `vendor/utils/observability/error-reporter.ts` keeps `createErrorReporter` and adds
  `registerErrorReporters`. `errorReporter` is a stable object that forwards each call to the
  reporters registered at the time of the call (an empty list before that: only logging).
  `app/start/error-reporters.ts` holds the `error-reporters` slot and registers at import.
  `src/index.ts` imports it right after the `bootstrap` slot line (and `node:process`): the
  Sentry bootstrap stays first. Only `index.ts` starts Sentry, so CLI scripts lose nothing.
- Manifest `sentry`: the per-file `sentry-service*` entries are dropped (the module folder covers
  them); the `imports` / `error-reporters` slots point to `app/start/error-reporters.ts`; `inBase`
  names the core port. `layering.spec.ts` takes `app/start/error-reporters.ts` as the assembly point.
- `redis-ttl.redis.test.ts` moved to `vendor/utils/redis/` as the plan says, but it also tested
  three writers of `app/`. It was split: the helpers stay in the core,
  `app/services/auth/redis-writer-ttl.redis.test.ts` takes the WS token and the passkey challenges.
  This adds no new spec entry.
- CSP: `config/ws-url.ts` (`wsUrlOf(config)`, `appWsUrl()`); `get-ws-url-service.ts` and
  `config/csp.ts` both use it; `CSP_HEADERS` stays computed at import.
- WS upgrade: `config/throttle-policy.ts` (the `ThrottlePolicy` type, re-exported by the registry),
  `config/ws-upgrade-throttle.ts` (`wsUpgradeShared` + `wsUpgradeThrottleConfigError`). The registry
  includes the same object, and its config error includes the reader's error. Three core specs now
  mock `#config/ws-upgrade-throttle.js` instead of the registry (same values, same expectations).
- `scrub-error.pg.test.ts`: the row's e-mail is typed as the column's type
  (`NonNullable<typeof users.$inferInsert.email>`), so the core spec has no `app/` import left.
- After C the production list `VENDOR_TO_APP_BASELINE` is already empty, and no temporary spec link
  is left. Step F's criterion on the list therefore holds from here on.

## Evidence of Completion

- `make check` at 82eb8c65: every step green except `upload-limits.transport.spec.ts` (the known
  intermittent spec); the whole backend suite alone: 302 files, 4363 passed. Frontend 2052, landing
  103, shared 171, documentation 41; lint 0 errors (3 existing playwright warnings).
- Profiles: the first `base` run failed the feat-430 rule "every spec specifier resolves". Three
  specs mock files of the Support module, which `base` drops. Fixed in 1a013c2f: the rule runs in
  the template only (no `.template.json`). Then from 1a013c2f, `make new-project` both profiles:
    - `base`: `make check` exit 0 (backend 3692 / 14 skipped, frontend 1518 / 3 skipped, code-link
      check skipped with its reason); the error-reporters slot is empty.
    - `full`: `make check` exit 0 (backend 4362 / 1 skipped, frontend 2052); `error-path.spec.ts`
      (logger → registered port → Sentry reporter → mocked `@sentry/node`) and the port specs: 7
      passed.
    - Each: `db-create`, `db-migrate`, `db-seed --demo`, backend started (scheduler off), golden path:
      anonymous 401, user login 200, `GET notifications` 200, `GET admin/users` 403, WS open, WS
      `admin/subscribe_online_users` 403. `support_open_chat` answers `not_found` in `base` (no
      module) and `validation_failed` in `full`. The throttle registry is valid in both, since the
      backend started.
    - Databases dropped and project folders removed afterwards.
- `make test-redis`: 24 files, 257 passed, 0 skipped. `make test-pg`: 79 files, 739 passed, 0 skipped.
- Backend with `WS_UPGRADE_SHARED_RATE_LIMIT_MAX=abc`: does not start ("Invalid throttle policy
  configuration: WS_UPGRADE_SHARED_RATE_LIMIT_MAX must be an integer >= 0, got \"abc\"").
- CSP: the document policy's `connect-src` of `dev` and this branch is identical (the WS URL
  included); with `CSP_SENTRY_ORIGIN` the Sentry origin is added in both, without it in neither.
- Golden path on this branch's backend (port 3111): the same steps as in the profiles, all as expected.
- `pnpm docs:build && pnpm docs:verify`: passed.
