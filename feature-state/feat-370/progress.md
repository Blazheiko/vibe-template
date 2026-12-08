# feat-370 progress

Ф3 of `docs/plan/template-simplification-plan.md`: layer order inside a feature; a file without a
role is a pure helper. Branch `chore/feat-370-feature-layer-order` (solo mode).

## Current state

Implemented, in review.

- `layering.spec.ts`: `featureRoleOf` (index, routes, jobs, controller, service, transformer,
  repository, else helper) and `FEATURE_LAYER_IMPORTS`: inside a feature layers import downwards
  only, type-only edges included. A helper imports no database module and no repository. Each rule
  has a negative control with a synthetic edge.
- Docs: architecture "Features" (uk/en).

## Evidence of Completion

- Baseline: dev @ f8213bc0 = tree of #1171 that passed `make check`.
- Mutation on real code: a type import of the controller into notifications-retention-service and
  a role-less file importing `#database/db` turn both rules red (4 tests); reverted.
- `notifications` (dev) and `avatar` (#1172: controller → service, routes → controller) pass.
- `make check`: exit 0. backend 4209, frontend 2020, landing 103, api-playground 129; bundle graph
  850 modules, no schema.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Not run: PG/Redis suites and e2e (a test-only change of the import graph check).
