# feat-335 — active session card overflows its section card below ~820px

## State

Implementation done, ready for review.

## Cause

`.session-list` (ActiveSessions.vue) is a grid with an implicit `auto` column. `.session-ua` is `white-space: nowrap`, so the min-content width of a `.session-card` is the whole user agent, and the grid item's automatic minimum stretches the column past the section card. `min-width: 0` on `.session-body` does not lower the flex item's min-content contribution.

## Files modified

- `packages/frontend/src/components/account/ActiveSessions.vue` — `.session-list { grid-template-columns: minmax(0, 1fr) }`; the user agent is cut with its existing ellipsis (full text in `title`).
- `packages/frontend/e2e/mock/account-layout.spec.ts` — regression test at 375 and 800px with a long Chrome user agent: every session card ends inside the section card, no horizontal overflow of the main area. Red before the fix (card right edge 852px vs 359 / 784).

## Evidence of Completion

- `make check`: exit 0. Tests: backend 4130 passed, frontend 1871, shared 168, landing 103, api-playground 122, scripts 133, documentation 26.
- `pnpm --filter frontend test:e2e`: 267 passed, 7 failed; `account-layout.spec.ts` 7/7 passed. Failures, none in the changed area:
  - Firefox launch (`Could not find profile folder`), same as on `dev` (see feat-334): `[firefox] mobile-layout` ×2, `[firefox] vue.spec.ts`, `[mock] install-app-firefox.spec.ts`.
  - `mobile-layout.spec.ts` "support input stays visible above bottom browser UI" on chromium / webkit / Mobile Safari: `/support` shows the sign-in modal, `.support-input` not found. Fails the same way on `origin/dev` without this change (stash check, chromium). Pre-existing, out of scope.
- Manual verification: screenshots of the sessions section with a long Chrome user agent at 375 and 800px — the card stays inside, the user agent ends with an ellipsis.

## Notes for Next Session

After review: merge into `dev`, then "Mark feat-335 done". The failing support-input mobile test on `dev` needs its own entry.
