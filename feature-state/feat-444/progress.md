# feat-444 progress

A failed server start is final.

## State

Done; evidence below.

## Decision

The review proposed a fresh `uWS.App()` per attempt. Instead, a failed start is final (option 1,
chosen with the owner):

- `src/index.ts`, the only production caller, exits the process on a failed start, so no retry
  ever happens there.
- The retry existed only for `server-lifecycle.spec.ts`.
- Making `server` a mutable per-attempt instance would touch `broadcastToChannel`, `stopServer`
  and the WS channel publishing for a scenario production does not have.

`startState` gains `failed`: a start that did not listen ends there, and every later
`initServer` is refused ("a failed start ends the process"), so no start serves beside the routes
of the failed attempt. `server-lifecycle.spec.ts` runs the failed start on its own module instance
(`vi.resetModules()`), checks that a retry is refused and no middleware ran, then starts the
module-level server normally.

## Evidence of Completion

- `make check`: exit 0 (backend 4374, frontend 2052, landing 103, shared 171, documentation 41,
  scripts 248).
- `make test-pg`: 79 files, 739 passed, 0 skipped. `make test-redis`: 25 files, 257 passed,
  0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed (request lifecycle, both locales).
- Golden path by hand on this branch's backend: anonymous 401, user login 200,
  `GET notifications` 200, `GET admin/users` 403, WS `ws_can` 403.
