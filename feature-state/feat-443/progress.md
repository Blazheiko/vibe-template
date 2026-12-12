# feat-443 progress

Layer-rule polish after the third review of the backend app/vendor split (cf3718f2).

## State

Done; evidence below.

## Changes

- `transformerOffenders`: a transformer imports no service at all (feature, `app/shared`,
  `app/realtime`, module) and no database module, not even as types, and a repository only for its
  row type. This is the same as the layer order and the `backend-feature` skill. The negative
  control's feature sample now flags the type import too.
- `indexStoreOffenders` also covers a module's `index.ts` (the existing `isModuleIndex`), with a
  negative control on `app/modules/ai/index.ts` (skipped without the module).
- `middlewares.md` (uk + en): the long sentence on the maps is split. `architecture.md` (uk + en)
  and the `backend-feature` skill state both rules as they are now. The task list status names the
  follow-up PRs.

## Evidence of Completion

- `make check`: every step green except `upload-limits.transport.spec.ts` (the known intermittent
  spec, failing alongside the frontend suite). The backend suite alone: 303 files, 4374 passed.
  `test:scripts` 248, frontend 2052, landing 103, shared 171, documentation 41.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Profile `base` from b1ef7021: `make check` exit 0 (backend 3697 / 20 skipped; the new module
  sample is skipped); database seeded, backend started, golden path: anonymous 401, user login 200,
  `GET notifications` 200, `GET admin/users` 403.
- PG / Redis suites not run: only the architecture spec and docs changed.
