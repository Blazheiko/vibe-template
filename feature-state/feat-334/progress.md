# feat-334 — account section description above its card on desktop

## State

Implementation done, ready for review.

## Files modified

- `packages/frontend/src/components/account/AccountSection.vue` — removed the 1024px media query (two columns: intro | card); a section is one column on every width. Comment updated.
- `packages/frontend/e2e/mock/account-layout.spec.ts` — at 1024 and 1280px: card below the intro and left-aligned with it, navigation left of the card, no horizontal overflow.
- `docs/plan/ui-polish-spec.md` — story 56 clarified (the two columns are navigation | sections).

The page grid (navigation | sections) in `views/UserAccount.vue` is unchanged. No public backend behaviour, no `documentation/` page describes this layout.

## Evidence of Completion

- `./init.sh` (install, `make check`, build): exit 0. Tests: backend 4130 passed, frontend 1871, shared 168, landing 103, api-playground 122, scripts 133, documentation 26.
- `pnpm --filter frontend test:e2e`: 268 passed, 4 failed. All 5 tests of `e2e/mock/account-layout.spec.ts` passed (two-column-free 1024 / 1280, phone, navigation scroll, re-scroll). The 4 failures are Firefox launches (`browserType.launch: Failed to launch the browser process … Could not find profile folder`): `[firefox] mobile-layout.spec.ts` ×2, `[firefox] vue.spec.ts`, `[mock] install-app-firefox.spec.ts`. Environmental: the same `vue.spec.ts` firefox test fails the same way on `origin/dev` without this change (stash check), also outside the sandbox. To confirm in the release PR's `e2e` job.
- Manual verification (golden path): `/account` in the mock e2e setup at 1280px — navigation on the left, in each section title → description → card; at 375px unchanged (one column, no navigation). Wider password card: the two fields share the row, reads fine.

## Notes for Next Session

After review: merge into `dev`, then the "Mark feat-334 done" PR (status `done`, evidence, delete `feature-state/feat-334/`).
