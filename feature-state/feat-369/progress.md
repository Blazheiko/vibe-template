# feat-369 progress

Ф3 of `docs/plan/template-simplification-plan.md`: `avatar` moved to `app/features/avatar/` in the new
route syntax. Branch `refactor/feat-369-features-avatar` (solo mode).

## Current state

Implemented, in review.

- `app/features/avatar/`: `routes.ts` (authenticatedGroup + defineAuthenticatedRoute, schemas next
  to the routes: a multipart upload with `maxBodySize` and `signedInBeforeBody`, group rate limit),
  controller (arrow handlers `(context, userId)`, answers `status: 'ok'` through `respond`, no
  fromResult), service, tests. No `index.ts`: nothing outside the feature uses it.
- Registry entry `contract-schemas/avatar.ts` removed; `http-routes.ts` includes `avatarRoutes`.
- `avatar-service.spec.ts` left the `no-conditional-expect` exception list (the list only
  shrinks): its 7 conditional expects now assert `Result.isX(result) ? result.x : result`.
- `layering.spec.ts`: a feature may import `app/controllers/shared/` (respond, mapControllerError),
  never another controller.
- Docs: storage, index (uk/en) paths.

## Evidence of Completion

- Baseline: dev @ f8213bc0 = tree of #1171 that passed `make check`.
- `make check`: exit 0 (first run red on format-check of two docs, fixed). backend 4205, frontend
  2020, landing 103, api-playground 129; migration drift none; bundle graph 850 modules, no schema.
- `make test-pg` (PG + Redis URLs): 72 files, 731 passed, 0 skipped (incl.
  storage-object-replacement on the moved service). `make test-redis`: 257 passed.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Not run: frontend e2e (no frontend change).
