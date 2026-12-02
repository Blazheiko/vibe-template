# feat-332 — progress

Scope: the feat-332 entry of `feature_list.json` (production image carries only the runtime part
of `shared/dist` and `backend/dist`; build info out of `dist`). Branch
`chore/feat-332-image-runtime-only` from `origin/dev` @ `69dc2a8b`.

## State

Complete and verified by the agent; ready for coordinator verification and `review`.

## What changed

1. **`Dockerfile`, builder step 5:** after the builds, `find packages/shared/dist
packages/backend/dist -type f \( -name '*.d.ts' -o -name '*.map' -o -name '*.tsbuildinfo' \)
-delete`, then the build fails if any file other than `.js` remains there (prints the list).
   Choice: a deny-list of the known non-runtime kinds cannot drop a `.js`; the allow-list check
   after it makes a new kind of file (e.g. an emitted `.json`) a loud decision instead of a silent
   drop or a silent leak. Pruning in place is safe: nothing in the builder after step 4 reads
   `dist`, and the stage is discarded. The local build output is unchanged (maps and
   declarations stay for development and project references).
2. **`packages/shared/tsconfig.json`:** `tsBuildInfoFile` → `./node_modules/.tmp/tsconfig.tsbuildinfo`.
3. **`packages/shared/package.json`:** `build` / `dev` → `test -d dist || rm -f
node_modules/.tmp/tsconfig.tsbuildinfo; tsc --build[ --watch]`; `clean` → `rm -rf dist
node_modules/.tmp` (the old `.tsbuildinfo` at the package root never existed).
4. **`packages/backend/tsconfig.json`** (the typecheck config): `tsBuildInfoFile` →
   `./node_modules/.tmp/tsconfig.tsbuildinfo` (distinct from `tsconfig.build.tsbuildinfo`).
   `tsc --noEmit` on this composite config still writes build info: before, `pnpm typecheck`
   created `backend/dist/.tsbuildinfo` (a `dist/` with only that file); now
   `node_modules/.tmp/tsconfig.tsbuildinfo`. Backend `clean` already removed `node_modules/.tmp`.
5. **Docs (both locales):** `backend/deployment.md` (builder step 6: what is deleted and why, the
   `.js`-only check); `reference/scripts.md` (shared `build`, `dev`, `clean`).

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

- shared, fresh `tsc --build`: no `dist/.tsbuildinfo`; `node_modules/.tmp/tsconfig.tsbuildinfo`.
- shared, second run: "up to date because newest input … is older than output
  'node_modules/.tmp/tsconfig.tsbuildinfo'".
- **Finding:** a composite project is judged up to date by its build info only, not by its outputs
  (unlike the non-composite `tsconfig.build.json` of the backend, feat-331). With the file out of
  `dist/`, plain `tsc --build` after `rm -rf dist` reported "up to date" and emitted nothing.
  Before this change, deleting one output file was not rebuilt either (verified on `origin/dev`:
  `rm dist/index.js` → "up to date … older than output 'dist/.tsbuildinfo'"); only deleting the
  whole `dist/` worked, because it took the build info with it. Hence the guard in `build` / `dev`:
  `pnpm build` with `dist/` deleted (build info kept) rebuilds all 512 files.
- `pnpm clean` removes `dist` and `node_modules/.tmp`; `pnpm build` after it rebuilds.
- backend: `pnpm typecheck` with no `dist/` writes `node_modules/.tmp/tsconfig.tsbuildinfo`, creates
  no `dist/`; `pnpm build` then adds `tsconfig.build.tsbuildinfo` next to it; `find dist -name
'*.tsbuildinfo'` → 0.
- `backend/tsconfig.build.json` has no `references` (`extends` does not inherit them), so the backend
  build never builds shared itself.
- **Residual (documented, not fixed):** a referencing build in build mode without `--force`
  (`vue-tsc --build` in landing `build`, frontend / api-playground `type-check`) after shared's
  `dist/` was deleted by hand, without `pnpm --filter shared build` or `pnpm clean`, sees shared as up
  to date: landing `vue-tsc --build` → `TS2307: Cannot find module 'shared/product'`. Every
  documented entry point (`pnpm dev`, `build:shared`, `build:landing`, `pnpm build` (topological),
  `make check`, Docker, `prod:local`) builds shared through its script first, and the `typecheck`
  scripts use `--force`. The alternative, keeping shared's build info in `dist/` (it is now pruned
  from the image anyway), would avoid this edge at the cost of the scope item.
- `shared-source` export condition and `tsx watch --conditions=shared-source` untouched.

## Evidence of Completion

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

- Images `vibe-feat-332:before` and `vibe-feat-332:after` kept locally for the coordinator.
- Not run: `make test-pg` / `make test-redis` (no DB/Redis code changed).
