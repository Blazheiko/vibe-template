# feat-353 progress

Follow-up of feat-352 Р3 (open question 4 of `docs/plan/register-identifier-plan.md`): the user
asked to remove the "VIBE" text above the sign-in card altogether. Branch
`feat/feat-353-no-logo-text` from `origin/dev` @ `d1d5a3a8` + registry #1137.

## Current state

Done; ready for review.

- `Login.vue`: the `.logo` element and its style are gone; the card starts with the product
  name (`h1`).
- `PRODUCT.logoText` (`shared/src/product`) had no other reader: removed with its field, the
  `vite-product.spec.ts` fixture and the `your-project.md` table row (both locales).
- Tests: `Login.spec.ts` (no `.logo`, the `h1` is `PRODUCT.name`), `e2e/mock/auth-look.spec.ts`
  (the card has no "VIBE").

## Evidence of Completion

- `./init.sh` (install, `make check`, build) exit 0: backend 279 files / 4171 tests, frontend
  141 / 2016, api-playground 12 / 129, landing 6 / 103, shared 168 pass, documentation 26,
  scripts 140; cold start `/login` 135.4 KB (uk), budget 136.7 KB.
- `CI=1 playwright test --project=mock`: 274 passed, 1 failed: `install-app-firefox.spec.ts`,
  which launches Firefox, and Firefox cannot start on this machine ("Could not find profile
  folder"), as in feat-351/352.
- Manual: the sign-in card without the logo text is what `auth-look.spec.ts` checks in Chromium
  at 1280×800.
