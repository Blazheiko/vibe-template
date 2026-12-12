# feat-439 progress

Review fixes of the backend app/vendor split (feat-429…438, diff 0ccb7a41..f5b59ce9).

## State

Done; evidence below.

## Fixes

1. Declaration files in the boundary graph. `collectImports()` dropped every `.d.ts`, so
   `vendor/types/types.d.ts` was outside the graph. Local declaration files are in the graph now;
   the spec asserts it is there, and a negative control imports a type of `app/` in it.
2. Module repositories under the repository rules. `isRepositoryFile()` now covers
   `app/modules/**/*-repository.ts` (`llm-usage-repository.ts`), module `*-service.ts` files count
   as services, and a module's `routes.ts` / `ws-routes.ts` / `jobs.ts` / controllers are answer
   layers. A negative control has `app/modules/ai/jobs.ts` import its own repository.
3. Middleware maps bound to one start. `initServer` refuses a second start before changing
   anything, and sets the maps only after `listen` succeeds. A failed start leaves them unset (or
   as they were). `server-lifecycle.spec.ts` checks both.
4. Docs. In `architecture.md` (both locales), the text below the table no longer describes the
   barrel, `app/websocket` and `services/`. It now says how a layer is read: by suffix in features,
   `app/shared` and modules; `app/http` is an answer layer; `app/realtime` is split into services
   and transport; `SHARED_UNSUFFIXED_SERVICES`; declaration files are in the graph. The request
   lifecycle (both locales) says `initServer` runs once and hands over the maps after `listen`.

## Evidence of Completion

- `make check`: exit 0 (backend 4366: +2 tests, frontend 2052, landing 103, shared 171,
  documentation 41, scripts 248).
- `make test-redis`: 25 files, 257 passed, 0 skipped. `make test-pg`: 79 files, 739 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path by hand on this branch's backend: anonymous 401, user login 200, `GET notifications`
  200, `GET admin/users` 403, WS open, WS `ws_can` 403, invalid WS messages `validation_failed`.
- Profiles not regenerated. No manifest changed, and the new module rule expects
  `llm-usage-repository.ts` only when the `ai` module is installed, `[]` otherwise.
