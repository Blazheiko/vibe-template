# feat-419 — Brand specs move next to the modules they check

Plan: docs/plan/backend-app-root-specs.md, "Крок B: brand-спеки до власників (feat-419)". Stacked on
feat-418 (`refactor/feat-418-architecture-specs`, PR #1239).

## State

- Started 2026-12-11 on `refactor/feat-419-brand-specs-owners` from origin/refactor/feat-418-architecture-specs f03f62e7.

## Baseline

- `pnpm --filter backend exec vitest run`: 4289 passed.
- `src/app/shared-brands.spec.ts`: 6 `it`, 7 `@ts-expect-error`.
- `src/app/secret-brands.spec.ts`: 6 `it`, 13 `@ts-expect-error`.
- `src/app/time-brands.spec.ts`: 8 `it`, 34 `@ts-expect-error`.
- Targets before: `domain/ids.spec.ts` 2, `services/auth/mfa/staff-policy-consumers.spec.ts` 0 `@ts-expect-error`.
