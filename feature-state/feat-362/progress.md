# feat-362 progress

Phase Ф1 of `docs/plan/template-simplification-plan.md`: CI setup action and script hygiene.
Branch `chore/feat-362-ci-setup` from `origin/dev` after #1162 (solo mode).

## Changes

- `.github/actions/setup` (composite): `pnpm/action-setup`, `actions/setup-node` with `.nvmrc`
  and the pnpm store cache, `pnpm install --frozen-lockfile`; inputs `install` and `cache`
  (`audit.yml` turns both off: it reads only the lockfile). It replaces the same three or four
  steps in eight jobs of six workflows (−82 / +45 lines). Workflows with a `paths` filter
  (docs, pg-tests, redis-tests, e2e-extra) list `.github/actions/**`; e2e-extra also
  `.github/scripts/**`. Dependabot watches `/.github/actions/setup` as well, so the pins move
  together.
- `scripts/{apt-archives,apt-timeouts,wait-apt-idle,retry}.sh` → `.github/scripts/` (CI-only);
  workflows, their own usage lines and the Testing page (both locales) follow.
- `package.json`: `//pnpm.overrides` gives each override group its reason and date (from the
  commits that added them) and a review date, 2027-03; AGENTS.md toolchain notes point at it.
- The workflow YAML was edited in place, without reformatting.

## Evidence of Completion

- Every changed workflow run by hand on the branch (`gh workflow run <file> --ref
chore/feat-362-ci-setup`), all `success`; every job's steps show
  `Run ./.github/actions/setup`, the e2e jobs `Run .github/scripts/…`:
    - CI (quality, e2e, e2e-live): https://github.com/Blazheiko/vibe-template/actions/runs/47828382005
    - Docs: https://github.com/Blazheiko/vibe-template/actions/runs/47828388210
    - PG tests: https://github.com/Blazheiko/vibe-template/actions/runs/47828393807
    - Redis tests: https://github.com/Blazheiko/vibe-template/actions/runs/47828398946
    - E2E extra (csp, stale-build, security): https://github.com/Blazheiko/vibe-template/actions/runs/47828404779
    - Dependency audit (install and cache off): https://github.com/Blazheiko/vibe-template/actions/runs/47828410448
- `make check`: exit 0. Tests passed: backend 4171, frontend 2017, api-playground 129, landing
  103, shared 168, documentation 29, scripts 151.
- `pnpm install --frozen-lockfile` passes with the notes key in `package.json`.
