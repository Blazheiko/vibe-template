# feat-418 — Layering spec into src/architecture, import-graph collector split

Plan: docs/plan/backend-app-root-specs.md, "Крок A: `layering.spec.ts` → `src/architecture/` (feat-418)".

## State

- Started 2026-12-11 on `refactor/feat-418-architecture-specs` from origin/dev b825bdb3.
- Baseline `./init.sh`: exit 0 (backend 4289, frontend 2061, shared 171, api-playground 129, landing 103,
  scripts 240).
- Baseline `vitest run src/app/layering.spec.ts`: 1 file, 40 tests passed.
