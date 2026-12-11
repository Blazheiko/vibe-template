# feat-417 progress

Move `src/db/` → `src/scripts/` and `src/shared-source.spec.ts` → `src/test-support/`. No behaviour change.

- Baseline: `./init.sh` exit 0 on origin/dev ec8d4098+86364a8c.

## Evidence

- `make check` exit 0: backend 4289, frontend 2061, shared 171, api-playground 129, landing 103, scripts 240; migration drift clean; cold start 139.0 / 140.6 KB.
- `test:pg` (throwaway pgvector + Redis containers): 79 files / 739 tests, 0 skipped. One run had a failure in `mfa-sign-in-http.pg.test.ts` (passkey pending activation); that file 3/3 green on rerun, full suite green.
- By hand on a throwaway container: `db:create`, `db:migrate`, `db:seed --demo`, `db:seed` (all skipped: idempotent), `node dist/scripts/seed.js` from the build.
- `pnpm docs:build && pnpm docs:verify` passed.
- Not run: e2e (no UI change), `test:redis` (no Redis code).
