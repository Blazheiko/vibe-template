# feat-332 — progress

Scope: the feat-332 entry of `feature_list.json` (production image carries only the runtime part
of `shared/dist` and `backend/dist`; build info out of `dist`). Branch
`chore/feat-332-image-runtime-only` from `origin/dev` @ `69dc2a8b`.

## State

Complete; verified independently by the coordinator; ready for `review`.

## What changed

1. **`Dockerfile`, builder step 5:** after the builds, `find packages/shared/dist
packages/backend/dist -type f \( -name '*.d.ts' -o -name '*.map' -o -name '*.tsbuildinfo' \)
-delete`, then the build fails if any file other than `.js` remains there (prints the list).
   Choice: a deny-list of the known non-runtime kinds cannot drop a `.js`; the allow-list check
   after it makes a new kind of file (e.g. an emitted `.json`) a loud decision instead of a silent
   drop or a silent leak. Pruning in place is safe: nothing in the builder after step 4 reads
   `dist`, and the stage is discarded. The local build output is unchanged (maps and
   declarations stay for development and project references).
2. **shared build info stays in `dist/` (coordinator decision, reverting the agent's move).**
   shared is a composite project: `tsc --build` judges it up to date by its build info alone, so
   with the file outside `dist/` a deleted `dist/` was not rebuilt. The agent added a guard to the
   shared `build`/`dev` scripts, but every referencing build in build mode without `--force`
   (`vue-tsc --build` in landing `build`, frontend / api-playground `type-check` and `build`) still
   saw shared as up to date and failed (`TS2307 Cannot find module 'shared/product'`). Keeping the
   file in `dist/` costs nothing for the image (step 5 deletes `*.tsbuildinfo`), so
   `packages/shared/tsconfig.json`, `package.json` and `reference/scripts.md` are back to dev.
3. (no longer applies)
4. **`packages/backend/tsconfig.json`** (the typecheck config): `tsBuildInfoFile` →
   `./node_modules/.tmp/tsconfig.tsbuildinfo` (distinct from `tsconfig.build.tsbuildinfo`).
   `tsc --noEmit` on this composite config still writes build info: before, `pnpm typecheck`
   created `backend/dist/.tsbuildinfo` (a `dist/` with only that file); now
   `node_modules/.tmp/tsconfig.tsbuildinfo`. Backend `clean` already removed `node_modules/.tmp`.
5. **Docs (both locales):** `backend/deployment.md` (builder step 6: what is deleted and why, the
   `.js`-only check).

## Image before / after

`docker build` of `origin/dev` @ `69dc2a8b` (`vibe-feat-332:before`) and of this branch
(`vibe-feat-332:after`); counts inside the image with `find`, sizes with `du -sh` (disk) and
`du -sh --apparent-size`.

|                                                | before            | after                    |
| ---------------------------------------------- | ----------------- | ------------------------ |
| `shared/dist` `.js`                            | 128               | 128                      |
| `shared/dist` `.d.ts`                          | 128               | 0                        |
| `shared/dist` `.map` (`.js.map` + `.d.ts.map`) | 256               | 0                        |
| `shared/dist` `.tsbuildinfo`                   | 1 (74 864 B)      | 0                        |
| `shared/dist` other                            | 0                 | 0                        |
| `shared/dist` size (disk / apparent)           | 2.4 MB / 729 KB   | 684 KB / 170 KB          |
| `backend/dist` `.js`                           | 396               | 396                      |
| `backend/dist` `.d.ts`                         | 0                 | 0                        |
| `backend/dist` `.js.map`                       | 396 (1 192 674 B) | 0                        |
| `backend/dist` `.tsbuildinfo` / other          | 0 / 0             | 0 / 0                    |
| `backend/dist` size (disk / apparent)          | 4.9 MB / 2.6 MB   | 2.8 MB / 1.5 MB          |
| image size (`docker image inspect .Size`)      | 773 539 089 B     | 771 774 346 B (−1.76 MB) |

`.js` bytes are identical before and after (shared 173 563 B, backend 1 518 221 B).
All 20 `exports` entry points of `shared` import in the after image (`node -e` with
`await import('shared/<subpath>')` from `/app/packages/backend`).

## Source-map decision: drop backend `.js.map` (and shared maps)

Evidence that nothing consumes them at run time or at build time:

- `CMD ["node", "dist/index.js"]`, no `NODE_OPTIONS` anywhere in the repo, no
  `--enable-source-maps` (grep over `*.ts`, `*.json`, `*.js`, `*.mjs`, `*.yml`, `Dockerfile`,
  `Makefile`, `*.sh`, excluding `node_modules` / `dist`).
- No `source-map-support` dependency or import.
- Sentry: only `@sentry/node` 11.10.0 (`sentry-service.ts`: `Sentry.init` with dsn, environment,
  release, sample rate; no `RewriteFrames`). No `@sentry/cli`, `sentry-cli`, `@sentry/esbuild-plugin`
  or any upload step in scripts, workflows or the Dockerfile. The Node SDK does not apply local
  source maps; without an upload Sentry never sees them, so stack frames are the `dist/*.js`
  positions with or without the files.
- The static server already refuses `*.map` paths (`static-server-security.spec.ts`), so the files
  were not served either.

If source-mapped server stack traces are wanted later: either keep the maps and start Node with
`--enable-source-maps`, or upload them to Sentry in CI; both are a separate feature.

## Build-info checks (TypeScript 6.0.3)

- backend: `pnpm typecheck` with no `dist/` writes `node_modules/.tmp/tsconfig.tsbuildinfo` and
  creates no `dist/`; `pnpm build` adds `tsconfig.build.tsbuildinfo` next to it; `find dist -name
'*.tsbuildinfo'` → 0. `tsconfig.build.json` has no `references`, so the backend build never builds
  shared itself.
- shared (build info in `dist/`, as on dev), coordinator: `rm -rf packages/shared/dist`, then
  landing `npx vue-tsc --build` (no `--force`) → exit 0 and shared rebuilt (the agent's variant
  failed here with TS2307). Deleting one output file alone is not rebuilt — the same as on dev
  before this feature (composite semantics), not a regression.
- `shared-source` export condition untouched.

## Evidence of Completion

- **Coordinator verification (2026-12-02), after the revert of the shared build-info move:**
    - own listing of the images: before — shared/dist `.js 128, .d.ts 128, .map 256,
.tsbuildinfo 1` (2.4M), backend/dist `.js 396, .map 396` (4.9M); final image
      (`vibe-feat-332:final`) — shared/dist `.js 128`, nothing else (684K), backend/dist `.js
396`, nothing else (2.8M).
    - container from the final image: health `healthy`, `Listening http://0.0.0.0:3000`,
      `/api/ready` → `{"status":"ok"}`; removed.
    - `make check` exit 0: backend `275 / 4130`, frontend `131 / 1871`, landing `6 / 103`,
      api-playground `11 / 122`, shared `tests 168, fail 0`, scripts `tests 133, pass 133`; lint 0
      errors. `pnpm docs:build && pnpm docs:verify` passed.
- The agent's runs below were made before that revert.

- **`make check`** (2026-12-02, after the last code/doc edit): exit 0. `format:check` clean;
  lint 0 errors (3 pre-existing frontend warnings); `check-bundle-graph: 845 modules, no schema
and no validator library`; `/login max 131.2 KB (uk), budget 133.8 KB`; backend
  `Test Files 275 passed (275)`, `Tests 4130 passed (4130)`; frontend `131 / 1871`; landing
  `6 / 103`; api-playground `11 / 122`; shared `tests 168, pass 168, fail 0, skipped 0`;
  documentation `tests 26, pass 26`; scripts `tests 133, pass 133, fail 0, skipped 0`.
- **`pnpm docs:build && pnpm docs:verify`**: exit 0, `verify-dist: all checks passed`.
- **`docker build`** before / after: both exit 0; listing and sizes in the table above.
- **Golden path (container):** `docker run -d --env-file <temp env>` of `vibe-feat-332:after` with
  the local `packages/backend/.env` (`PGSQL_HOST`, `REDIS_HOST`, `DATABASE_URL` host →
  `host.docker.internal`, `HOST=0.0.0.0`; the temp file deleted right after the start):
  `docker inspect` health `healthy`, logs `Listening http://0.0.0.0:3000`, `curl
/api/ready` inside → `{"status":"ok"}`. Container removed.
- Not run: `make test-pg` / `make test-redis` (no DB / Redis code changed), Playwright (no UI
  change).

## Notes for Next Session

- Not run: `make test-pg` / `make test-redis` (no DB/Redis code changed).
