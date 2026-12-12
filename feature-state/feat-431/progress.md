# feat-431 progress

PR 3 of `docs/plan/backend-app-vendor-split-tasks.md` (step C): the error-reporter port, the
scheduler-engine utilities and the two indirect paths.

## State

Implemented; evidence below.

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
