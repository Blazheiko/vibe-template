# feat-440 progress

Second review fixes of the backend app/vendor split (review of feat-439 at 17ee0013).

## State

Done; evidence below.

## Fixes

1. Overlapping `initServer()` calls. `started` was set after `listen`, so two concurrent calls both
   registered routes. The start now takes a `starting` state synchronously, before any route is
   registered. It refuses a call while starting or started, and goes back to `idle` when the
   listen fails, so a retry stays possible (`server-lifecycle.spec.ts` keeps its fail-then-start
   case). The new `server-start-once.spec.ts` runs two calls side by side over a fake uWS whose
   listen answers on the next tick, and checks: one fulfilled, one refused ("already started"),
   routes registered once, one listen, the first start's maps. With the reservation removed the
   spec fails.
2. Module repository test. It pinned the exact list of module repositories. It now checks that the
   known AI repository is classified as one and is present when the `ai` module is installed. A
   temporary `app/modules/ai/usage/probe-repository.ts` passes the architecture spec (removed
   after). The negative control (a module job importing its repository) stays.

## Evidence of Completion

- `make check`: exit 0 (backend 4367, frontend 2052, landing 103, shared 171, documentation 41,
  scripts 248). The first run failed typecheck on the new spec (`allSettled` over an array
  variable is not a tuple); fixed.
- `make test-redis`: 25 files, 257 passed, 0 skipped. `make test-pg`: 79 files, 739 passed, 0 skipped.
- Golden path by hand on this branch's backend: anonymous 401, user login 200,
  `GET notifications` 200, `GET admin/users` 403, WS `ws_can` 403.
- No docs change: the request lifecycle already says a second start is refused before anything
  changes.
