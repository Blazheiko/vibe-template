# feat-486: Every state-changing authenticated route declares csrf_guard

## State

Implemented on `fix/feat-486-csrf-route-rule`; PR to `dev` open for review (not merged, `make feature-finish` not run).

## Context

Plan `docs/quality/code-quality-gaps.md`, section "P0. Mutation testing": every SURVIVED mutant
becomes a task with a mechanism that stops it. `route-csrf-avatar` (feat-479) survived: removing
`csrf_guard` from `POST /avatar` and `DELETE /avatar` passed every check the mutant ran.
Owner decision: `session_web` / `csrf_guard` stay explicit per route group (no global wiring).

## Finding

The rule over the whole route table already exists in
`packages/backend/src/app/http/web-and-api-routes.spec.ts` (run by `make check`):

- "every route with session_web also has csrf_guard right after it" (any method, so anonymous
  cookie-session routes such as login and register are covered: an anonymous session carries a
  token, which closes login CSRF);
- "every route that changes data is a web route" (every POST/PUT/PATCH/DELETE has `csrf_guard`);
- `OUTSIDE_WEB`: routes without `session_web`, each with a reason (`GET /ping`, `GET /ready`,
  `GET /auth/methods`); `EFFECTFUL_GET` for safe-method routes with action names.

With the mutant applied by hand both tests fail. The mutant survived only because its catalogue
checks named `route-access.spec.ts` and `avatar-controller.spec.ts`, not this spec. No real route
lacks `csrf_guard`: every unsafe HTTP route (102 routes dumped) starts `session_web, csrf_guard`.
WebSocket routes are outside the table: the upgrade carries a one-time token in
`Sec-WebSocket-Protocol`, not the cookie.

## Changes

- `scripts/mutants/catalogue.mjs`: `route-csrf-avatar` checks and targets the two
  web-and-api-routes tests; new `route-csrf-notifications` (notification group without
  `csrf_guard`), same targets. 15 mutants (the catalogue test allows 10-15).
- `route-access.spec.ts`: the `/notifications` list checks only `auth_guard` (the CSRF part was
  a duplicate of the whole-table rule); comments point to web-and-api-routes.spec.ts.
- `web-and-api-routes.spec.ts`: a comment naming it as the CSRF rule for the table and the WS
  reason.
- `docs/quality/mutants.md`: generated rows, "Знахідки" says the survivor is closed by feat-486
  and why it survived.
- Public docs unchanged: `documentation/{,en/}backend/web-and-api-routes.md` already say the
  spec enforces the rule.

## Baseline

`./init.sh` at `origin/dev` `c18fce20`: green (backend 4633, frontend 2172, landing 103,
shared 177, documentation 51 tests).

## Evidence of Completion

- `make check` at `8e542192`: exit 0; backend 331
  files / 4633 tests, frontend 160 / 2172, landing 6 / 103, shared 177, documentation 51,
  scripts 311 (incl. `scripts/mutants.test.mjs` 24), 0 failed.
- `pnpm mutants --only route-csrf-avatar,route-csrf-notifications --timeout 3600` at
  `faf6eb05`: `mutants-summary: KILLED 2, SURVIVED 0, INVALID 0, TIMEOUT 0, NOT_VERIFIED 0`,
  both by `unit` (web-and-api-routes.spec.ts, both tests), control green. Two earlier runs with
  the default 600 s timeout ended TIMEOUT / NOT_VERIFIED on `tsc` (and once a broken temp
  install) while swap was 19.3/20 GB and load ~45; not recorded.
- Vitest `web-and-api-routes.spec.ts` + `route-access.spec.ts`: 41 pass; with either mutant
  applied by hand: 2 fail (the two target tests), `route-access.spec.ts` stays green.
- Docs build not run: no page in `documentation/` changed.
- Golden path: no runtime behaviour changes (tests and catalogue only).

## Notes for Next Session

After review: `make feature-finish ARGS="feat-486 --pr '#<n>' --evidence '<line>'"`.
