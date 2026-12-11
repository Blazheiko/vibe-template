# feat-425 progress

## State

In progress. Step C of [the api-playground extraction plan](../../docs/plan/api-playground-extraction.md).

Prerequisite: the external repository `Blazheiko/api-playground` is verified at `main` `3f166135634481e9fce9363e909c612da0d181de` (CI run 48805964577 green); minimum core `c0e6078c` (feat-423).

## Decisions

- `dev-playground` → `dev-doc-routes` (Makefile) / `dev:doc-routes` (package.json): the backend alone with `DOC_PAGE=true`, for the external playground (the plan's preference).
- `documentation/playground/index.md` stays at its path (links point to it), shortened to the external repository, how to turn `/doc/routes` on, and the format.

## Evidence of Completion

- Baseline `./init.sh` green on `origin/dev` before changes.
- `make check` exit 0 (backend 4352, frontend 2058 — the 3 tests of the deleted guard-copies spec are gone —, landing 103, shared 171, documentation 34, scripts 240). A first run failed in backend with `ENOTEMPTY … rmdir node_modules/.vitest-cache`: a race on the cache backend and frontend share (the playground and landing always had their own); not caused by this change, the rerun was green.
- `node --test scripts/check-fast.test.mjs`: 14 passed; `make verify-makefile`: 63 targets OK.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- `grep -rn "api-playground"` (no node_modules/dist): only links to github.com/Blazheiko/api-playground, history (ADR notes, plans, archive), the csrf anchor and the check-fast test that a removed folder is no package.
- `make new-project` with `PROFILE=base` and `PROFILE=full` from the committed state (`b78355ce`): exit 0, `packages/` = backend, frontend, landing, shared; remaining mentions only the external repository link.
- By hand: the external playground at `3f166135` (fresh clone, `pnpm install --frozen-lockfile`, `pnpm dev`) against this branch at `b78355ce` started with the README command (`APP_ENV=local DOC_PAGE=true CSRF_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174 make dev-backend`): `/api/doc/routes` via its proxy 200, version 1, prefix `api`, 27 HTTP / 3 WS top-level nodes; the UI lists the routes; `GET /api/ping` via the proxy 200.
