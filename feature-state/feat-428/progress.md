# feat-428: base test:e2e green

Task list: docs/plan/template-simplification-plan.md (Ф7 acceptance, split out), a dependency of feat-470.

## State

- Done 2026-12-16. In a `PROFILE=base` project the mock e2e had 40 failing specs (39 mock + 1 chromium). The specs now ask which modules are installed (`e2e/mock/modules.ts`: `moduleInstalled`, `notInstalled`): `accountLoaded` waits for the OAuth sign-in methods only with `oauth`; `admin-roles`, `admin-tables`, `dashboard` build the menu / pages with or without the knowledge base; the support chat specs, the palette specs (`themes`), the push channel, the social buttons skip with a reason when their module is absent; `admin-staff-mfa` uses `/admin/users` instead of the knowledge base.
- Two backend route specs that feat-458 added assumed the oauth routes (`success-status.spec.ts`, `web-and-api-routes.spec.ts`): they failed `make check` of every base project on `dev` (the nightly of `main` predates it). Module-aware now.
- `profiles.sh e2e <dir>` and a last step in the `profile` job of `profiles.yml` (`./.github/actions/playwright-browsers`, then `Frontend e2e (mock)`), for `base` and `full`. It is the last step: placed before the PG and Redis suites it stood in the same runner and the Redis suite failed in `full` twice.

## Evidence of Completion

- Base project (`profiles.sh new base … nightly-base`): `profiles.sh check` exit 0 (frontend 1622, backend 3956, landing 103); `profiles.sh e2e` 246 passed, 11 skipped, 0 failed. Before: 216 passed, 40 failed.
- Full tree: `make check` exit 0 (frontend 2161, backend 4632, landing 103); `pnpm --filter frontend test:e2e` 279 passed.
- Profiles workflow run by hand on the branch ([49854708043](https://github.com/Blazheiko/vibe-template/actions/runs/49854708043), [49863001130](https://github.com/Blazheiko/vibe-template/actions/runs/49863001130)): `base` success and `full` success, both with the `Frontend e2e (mock)` step green, in the second. Two earlier runs failed `base` / `full` at `make check` (my unused eslint directives, then the two backend route specs), fixed. For comparison `dev` itself ([49860350065](https://github.com/Blazheiko/vibe-template/actions/runs/49860350065)): `base` failed at `make check`, `full` and `add` succeeded.
- **Not green:** the `base + template:add` job failed `PG and Redis tests` in run 49863001130 on `logout-all.redis.test.ts` ("answers 200 with a new anonymous session; the left records open nothing", `RedisUnavailableError`); the same test failed in `full` of 49854708043 (twice, with the e2e step before it) and in `add` of the nightly on `main` before. It passes in `redis-tests.yml` on `dev` ([49860008347](https://github.com/Blazheiko/vibe-template/actions/runs/49860008347)). It moves between jobs and has nothing to do with this change: a separate flake to chase.
- Not clicked through in a browser.

## Notes for Next Session

- A spec of the base that looks at what a module adds: `moduleInstalled('<name>')` (e2e) or `moduleInstalled` from `test-support/modules.js` (backend); a skip with `notInstalled(name, why)`.
- feat-470 (`mockContract`) is next.
