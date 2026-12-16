# feat-456 — Guides follow the generator's next steps

`make new-project` ends with "Next: … make setup, make services-up, make db-create db-migrate, make db-seed ARGS=--demo and make dev". The quick start sends the reader to `make first-run` and never says it is the same sequence (`first-run: setup services-up db-create db-migrate` + `db:seed --demo`, Makefile). Documentation only, both locales; the generator is not changed (owner decision, 2026-12-16).

## Plan

1. `new-project.md` ("After creating"): say the five steps are what the generator prints and that `make first-run` runs them in one go.
2. `getting-started.md` (step 1): same sentence next to `make first-run`.
3. `pnpm.md`: the generator names Make commands; say which pnpm commands the Make steps map to.
4. `docs:build && docs:verify`, `make check`.

## Evidence of Completion

- `make check` exit 0: landing 103, frontend 2071, backend 4593, shared 257 tests, 0 failed.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- PG and Redis suites not run: documentation only.
- Golden path: the sequence the guides now name (`make setup`, `services-up`, `db-create db-migrate`, `db-seed --demo`) is what `first-run` in the Makefile runs; both setup paths were run end to end in feat-453 (#1288).
