# feat-325 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-325, "межа JSON"). Branch
`fix/feat-325-json-boundary` from `origin/dev` @ `72925731` (registry with feat-325 `in_progress`,
#1022).

## State

Implementation complete. **A full `make check` after the last edit has not completed** (see
Evidence): it must be run once before `review`.

## What changed

- **Helper.** `shared/utils` exports `parseJson(raw: string): unknown` (`packages/shared/src/utils/json.ts`):
  the parsed value, `undefined` for broken JSON, never throws. `null` and `42` come back as values
  for the caller to narrow.
- **Lint ban.** `scripts/eslint-rules/no-json-parse-cast.mjs` (rule id `json-boundary/no-parse-cast`)
  reports `JSON.parse(...) as T` and `<T>JSON.parse(...)` except `as unknown`; a bare
  `JSON.parse(...)` is left to `no-unsafe-*`. Wired into all four ESLint configs (root:
  backend, shared, scripts, documentation; `frontend`, `api-playground`, `landing`, including
  their Vite configs and `.vue` files), tests left out (`*.spec.ts`, `*.test.ts`,
  `backend/src/test-support`, `__tests__`, `e2e*/`).
    - **Deviation from the spec (rule, not `no-restricted-syntax`).** The spec names
      `no-restricted-syntax` with the same selector. A later config block that sets
      `no-restricted-syntax` for a file replaces the options of an earlier one: the root config
      already has a block for the Redis expiry ban on `backend/src/**`, the frontend has its own
      block, and feat-328 adds another for `backend/src/app/**`. The ban would have to be repeated
      in every such block and would vanish silently from the next one. A tiny rule (no type
      information, selector unchanged) under its own plugin namespace `json-boundary` (not
      `local`, which the frontend already defines for `no-brand-cast` and feat-327 extends) keeps
      the block self-contained.
    - Rule tests: `scripts/eslint-rules/no-json-parse-cast.test.mjs` (7 valid, 7 invalid; run by
      the root `pnpm test`).
- **Fixed places:**
    - `backend/src/app/websocket/ws-session-auth.ts`: a token record that is not a JSON object
      (broken, `null`, `42`, a string) takes the "invalid token data" branch: `logger.warn` and
      `missing` (401), no session lookup. Before: `null` was a `TypeError` and broken JSON a
      `SyntaxError`, both logged by the catch-all as `logger.error` (and so reached Sentry).
    - `frontend/src/utils/post-sign-in-target.ts`: parsed with `parseJson`, fields read through
      `in` narrowing; no try/catch needed any more.
    - `frontend/vite.build-timestamp.ts`: imports `parseJson` by path,
      `../shared/src/utils/json` — a Vite config loads before the `shared-source` condition and
      would read stale `shared/dist` (feat-193, the frontend config bans `shared/*` there);
      `json.ts` has no imports. A `build-meta.json` that is not an object with `buildTimestamp`
      stops the worker build with "no buildTimestamp in …; build the app first" instead of a
      `TypeError` / `SyntaxError`. (A numeric mark is still accepted and checked as before.)
    - `backend/src/vendor/utils/logger.ts` (Sentry stream): `LogEntry` is now a record of
      `unknown` fields (each was already checked where read); a line that is not a JSON object
      reports nothing.
    - `api-playground/src/stores/api-settings.ts` (×2): both storages read with `parseJson` and
      field-by-field checks; header values keep only string entries. A stored `null` / `42` /
      broken entry is now no entry (defaults kept, no `console.error`, no reset write).
- **Docs:** no public page describes the log level of a malformed WS token record; the response
  (401) is unchanged, so `documentation/` is not touched.

## Files modified

`eslint.config.ts`, `packages/{frontend,api-playground,landing}/eslint.config.ts`,
`scripts/eslint-rules/no-json-parse-cast{.mjs,.d.mts,.test.mjs}`,
`packages/shared/src/utils/{json.ts,index.ts}`, `packages/shared/test/json.test.js`,
`packages/backend/src/app/websocket/ws-session-auth{.ts,.spec.ts}`,
`packages/backend/src/vendor/utils/logger{.ts,.spec.ts}`,
`packages/frontend/src/utils/post-sign-in-target.ts` (+ spec),
`packages/frontend/vite.build-timestamp.ts`, `packages/frontend/src/__tests__/build-timestamp.spec.ts`,
`packages/api-playground/src/stores/api-settings.ts` (+ spec).

## Evidence of Completion

- **Baseline:** `make check` on the untouched branch got through build, Makefile/compose checks,
  `format:check` and `typecheck` green; it was stopped in `lint` after 70 minutes (six worktrees
  linting at once, load average ~45), not on a failure.
- **Red first:**
    - shared: `SyntaxError: The requested module '../dist/utils/index.js' does not provide an export named 'parseJson'`.
    - backend `ws-session-auth.spec.ts`: `Tests 2 failed | 28 passed (30)` — the `null` and
      `{not json` token records (logged as error, no warning).
    - frontend `build-timestamp.spec.ts`: `Tests 4 failed | 13 passed (17)` — `null`, `42`,
      `{not json`, `[]` in build-meta.json.
    - The `null` / `42` / broken cases of `post-sign-in-target` and the logger stream were already
      handled by a catch; their tests pin the behaviour.
- **Ban proven:** a temporary `export const __probe325 = JSON.parse("{}") as { a?: number }` plus
  an `as unknown` twin in one non-test file of each package (backend app, backend vendor, shared,
  frontend src, frontend `vite.product.ts`, api-playground, landing `build/`):
  `✖ 7 problems (7 errors, 0 warnings)`, exactly the 7 casts, all `json-boundary/no-parse-cast`;
  the `as unknown` lines pass. Probes removed (`git checkout`).
- **`make check`:** **not completed.** The run after the last edits was killed by the
  harness in `format:check` ("system is running low on memory": six worktrees checking at once),
  not by a failure. The same steps were run one by one instead, after the last edit:
    - `prettier --check` on every changed file: `All matched files use Prettier code style!`
    - typecheck: `shared` `tsc --build`, `backend` `tsc --noEmit`, `api-playground`,
      `frontend`, `landing` `vue-tsc --build --force`: no errors.
    - `eslint` on every changed file (incl. the three package configs): clean (it first caught a
      `no-base-to-string` in `vite.build-timestamp.ts`, fixed). Full `eslint .` not run.
    - `check:bundle-graph`: `845 modules, no schema and no validator library.`
    - `check:cold-start`: `/login max 131.2 KB (uk), budget 133.8 KB.`
    - tests: shared `ℹ tests 167 / pass 167 / fail 0`; eslint rules + scripts
      `ℹ tests 61 / pass 61 / fail 0`; api-playground `Tests 120 passed (120)`; frontend
      `Test Files 131 passed (131)`, `Tests 1870 passed (1870)`; backend `Tests 3 failed | 4124
passed (4127)` — the 3 in `auth-service.contract.spec.ts` / `oauth-service.spec.ts`
      (untouched, timing under load) passed on rerun: `Test Files 2 passed (2)`, `Tests 229
passed (229)`.
- Not run here (coordinator runs them serially on the shared local services): `make test-pg`,
  `make test-redis`, e2e.
- **Golden path:** covered by the unit tests above (a valid token record still opens the socket:
  `ok when token and session match`; a fresh remembered target is still returned once).
