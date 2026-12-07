# feat-368 progress

Ф3 of `docs/plan/template-simplification-plan.md`: `app/features/` with layering rules;
`notifications` moved. Branch `refactor/feat-368-features-notifications` (solo mode).

## Current state

Implemented, in review.

- `app/features/notifications/`: routes, controller, services (center, delivery, user notices,
  retention, push texts), repositories, transformer, `jobs.ts` (retention job), tests; `index.ts`
  exports `userNotificationService` and its type only.
- Entries: `index.ts` for any code outside; `routes.ts` only from `app/routes/http-routes.ts`;
  `jobs.ts` only from `app/scheduler/jobs/index.ts`.
- Push sender reads no notification preferences: `notification-service` checks them before the
  push (no cycle across the feature boundary); the preference tests moved with it.
- `asNotificationProvider` moved to `app/services/auth/` (its only users).
- Feature repositories left the `#app/repositories` barrel; notification transformer left the
  transformer barrel.
- `layering.spec.ts`: layer rules by file role inside a feature; imports into a feature only
  through its entries (negative controls); `index.ts` exports no repository, controller,
  transformer, routes or jobs; feature files import no `app/controllers`.
- Docs: architecture "Features" section (uk/en), notifications, web-push, routing, scheduler
  (uk/en), ADR 0005, skills `backend-feature` and `scheduled-job`.

## Evidence of Completion

- Baseline: dev @ 26fd64e6 = tree of #1170 that passed `make check`.
- Regression found and fixed on the way: re-exporting `asNotificationProvider` (imports
  `shared/responses`) and the retention service from `index.ts` made every consumer load them;
  `support-service.spec.ts` (`vi.resetModules()` per test) went from 2.2 s to 10.8 s and auth specs
  timed out under `make check` load (4 failed). After moving the job to `jobs.ts` and the helper to
  auth: support spec 1.8 s; backend suite 52 s warm (dev 68 s).
- `make check`: exit 0. backend 4205, frontend 2020, landing 103, api-playground 129; migration
  drift: none; bundle graph 850 modules, no schema.
- `make test-pg` (PG + Redis URLs): 72 files, 731 passed, 0 skipped (incl.
  `notification-http.pg.test.ts` on a real server). `make test-redis`: 257 passed.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Not run: frontend e2e (no frontend change).
