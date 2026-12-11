# feat-425 progress

## State

In progress. Step C of [the api-playground extraction plan](../../docs/plan/api-playground-extraction.md).

Prerequisite: the external repository `Blazheiko/api-playground` is verified at `main` `3f166135634481e9fce9363e909c612da0d181de` (CI run 48805964577 green); minimum core `c0e6078c` (feat-423).

## Decisions

- `dev-playground` → `dev-doc-routes` (Makefile) / `dev:doc-routes` (package.json): the backend alone with `DOC_PAGE=true`, for the external playground (the plan's preference).
- `documentation/playground/index.md` stays at its path (links point to it), shortened to the external repository, how to turn `/doc/routes` on, and the format.

## Evidence of Completion

Pending.
