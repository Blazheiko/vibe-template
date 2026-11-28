# feat-284 · Router meta.public, catch-all 404, hygiene

Tasks T32–T38 of [docs/plan/frontend-tasks.md](../../docs/plan/frontend-tasks.md). Branch `feat/fe-router-meta-404`, owner Blazheiko.

## State

All tasks T32–T38 done; ready for review.

## Baseline (T32)

`main` `74b632c8` (feat-278, feat-279, feat-288 merged) in a worktree: `make check` green on main CI.

## Changes

- **T33.** `RouteMeta` (in `src/env.d.ts`) gets `public` and `scrollable`; `title` is gone. Public routes: `/`, `/login`, `/register`, `/verify-email`, `/reset-password`, `/oauth/link/confirm`, `/about`, the four legal pages (also `scrollable`). `App.vue`: `isScrollablePage` from `route.meta.scrollable`, `SCROLLABLE_ROUTES` removed.
- **T34.** `initializeApp` asks `isPublicAddress(router, path)` (`utils/route-path.ts`): the route the normalized path resolves to and its `meta.public`. `PUBLIC_PATHS` removed. feat-211 kept: `/Reset-Password/`, `/reset-password/`, `/RESET-PASSWORD`, `/reset%2Dpassword` are public.
- **T35.** Catch-all `/:pathMatch(.*)*` → lazy `NotFoundView.vue` (`meta.public`, i18n `notFound.*` in en/uk/pl). The server still answers 200 with the SPA shell (out of scope).
- **T36.** `beforeEach` returns its decision (no `next`); `redirectWithoutUrlToken` types its query as `LocationQueryRaw`, so the `as never` at its registration is gone (and an assertion in its spec that ESLint then called unnecessary).
- **T37.** Unused `meta.title`, `AppHeader`'s `title` prop and the dead `.title-slot`, `.app-header h1`, `.nav-badge` styles removed; the SW push fallback title is `PRODUCT.name` (was `'Easy Chat'`); `dompurify` out of the stack table of the frontend docs (both locales).
- **T38.** `stores/state.ts` and `utils/app-type.ts` (`isPwaMode`, called while the store builds) check `typeof window.matchMedia === 'function'`.
- Docs: the router paragraph of `documentation/frontend/index.md` (+ en): `public`, `scrollable`, `isPublicAddress`, the 404 page.

## Evidence of Completion

- `make check`: exit 0 (frontend 1072 tests, backend 3989).
- New tests: `utils/__tests__/public-address.spec.ts` (21: the public and private table on the real routes, feat-211 spellings, the 404 route), `stores/__tests__/state-no-matchmedia.spec.ts`, `e2e/mock/not-found.spec.ts` (4: 404 anonymous and signed in, `/account` → `/login?redirect=…`, `/Reset-Password/?token=…` stays public).
- `pnpm --filter frontend test:e2e`: 142 passed.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.

## Observed

- e2e-live on the status PR #925 (feature_list.json only) failed once in `audit-log.spec.ts:65` (an admin finds a password change and a logout everywhere); the rerun was green. A flake of that test, to watch.

## Notes for Next Session

- Next feature for this owner: `feat-283` (native dialogs).
