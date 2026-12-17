# feat-477: e2e mock server bypasses the Vite 8 command lock

## State

Review on `fix/feat-477-vite-preview-lock`.

## Context

Release PR #1323: `e2e` and `browsers` fail at web server start-up with
`vite:command-lock` "Found another Vite preview process for this project at
http://localhost:4173/". Every other job is green (csp, security, live, live-passkey, live-prefix,
stale-build, sentry, quality, app-image, test-pg, test-redis).

## Baseline

`origin/dev` @ `b9099fff` is the feat-476 merge: `make check` green there (feat-476 evidence).

## Done

`playwright.shared.ts`: the mock server (`dist-e2e-mock`, its own port) runs `vite build` and
`vite preview` with `--bypass-lock`; APP_SERVER keeps the lock. Vite 8's `vite:command-lock`
refuses a second build/preview of the same root, config and mode; locally the app runs on
`vite dev`, so only CI (two previews) met it.

## Evidence of Completion

- Reproduced: `CI=1 pnpm --filter frontend test:e2e` without the fix fails at start-up with
  `vite:command-lock` "Found another Vite preview process for this project at
  http://localhost:4173/", as in #1323's `e2e` and `browsers`.
- With the fix: `CI=1 pnpm --filter frontend test:e2e` 279 passed (2.3m).
- `CI=1 pnpm --filter frontend test:e2e:browsers`: servers start; 91 passed, 83 failed, all in
  `firefox`/`mock-firefox` with `browserType.launch: Failed to launch the browser process` (local
  Firefox does not start; webkit and Mobile Safari pass). Firefox is verified by the release CI.
- `make check` exit 0: shared 177, landing 103, frontend 2172, backend 4632, documentation 51,
  scripts 287 (0 failed).
- Not needed: test-pg, test-redis, docs (e2e config only).
