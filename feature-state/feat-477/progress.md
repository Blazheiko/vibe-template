# feat-477: e2e mock server bypasses the Vite 8 command lock

## State

In progress on `fix/feat-477-vite-preview-lock`.

## Context

Release PR #1323: `e2e` and `browsers` fail at web server start-up with
`vite:command-lock` "Found another Vite preview process for this project at
http://localhost:4173/". Every other job is green (csp, security, live, live-passkey, live-prefix,
stale-build, sentry, quality, app-image, test-pg, test-redis).

## Baseline

`origin/dev` @ `b9099fff` is the feat-476 merge: `make check` green there (feat-476 evidence).

## Evidence of Completion

(pending)
