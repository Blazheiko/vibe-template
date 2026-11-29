# feat-289 · Typecheck without a shared/dist rebuild race

Branch `fix/typecheck-shared-race`, owner Blazheiko.

## State

Done; ready for review.

## Cause

`pnpm -r typecheck` ran the package typechecks in parallel. The typechecks of frontend, api-playground and landing are `vue-tsc --build --force` over a `tsconfig.app.json` that references `../shared`. `--force` rebuilds every referenced project, so all three rewrote `shared/dist` at the same time while the others read it. The quality job then failed at random: exports of `shared/contracts` reported missing (`buildUrl`, `AnyContract`, `BodyOf`, `KindOf`, `PathOf`, ...), in different files each run. CI run 46236100338 on `feat/fe-support-admin-split` failed this way (`useSupportChat.ts`, `api-client.ts`, `notifications.ts`), and another run failed with `api.ts`, `base-api.ts`, `ws-client.ts`. The same trees were green in other runs.

## Change

- Root `package.json`: `typecheck` is `pnpm -r --workspace-concurrency=1 typecheck`. The packages run one at a time, so only one build writes `shared/dist` at a time.
- Cost: locally `pnpm typecheck` takes 22 s, and the frontend is most of it.

## Evidence of Completion

- `pnpm typecheck` locally: exit 0, 22 s.
- Local `make check`: format, typecheck (all packages, one at a time) and lint green. 4 frontend unit tests hit the 5 s timeout under machine load (load average 28): `base-api-csrf.spec`, `sentry-tracing.spec`. Both files are unrelated to the change and pass alone (34/34). CI is the evidence: below.

## Notes for Next Session

- Kept `--force` in the package scripts (they check fresh, without a stale `.tsbuildinfo`).
