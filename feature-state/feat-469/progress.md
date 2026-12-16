# feat-469: split utils/api.ts

Task list: docs/plan/template-simplification-f6-tasks.md (section feat-469).

## State

- Done 2026-12-16. `utils/api.ts` (532 lines) is gone. The base domains are in `src/endpoints/<domain>.ts` (`auth`, `mfa`, `passkey`, `account`, `notifications`, `main`, `avatar`, `admin`), re-exported by `@/endpoints`; the push API is `modules/push/api.ts`, the support chat and knowledge-base API `modules/support/api.ts` (module-owned, so a `base` project no longer carries them; their `inBase` manifest entries are gone). Dead exports removed: `adminUsersApi`, `adminOnlineHistoryApi`, `adminAuditEventsApi`, `authApi.reauthOptions`, three push methods. All ~65 importers and the specs' `vi.mock` paths follow.
- **Deviation from the plan, on purpose:** the wrappers that only delegate to `callApi` (e.g. `mfaApi.status`, most of `accountApi`, `notificationsApi`, `pushSubscriptionApi`) were NOT removed. Removing them means rewriting the call sites and the mocks of about 30 specs that fake these objects; it is a separate, purely mechanical step with no behaviour gain. The wrappers that carry a policy (`csrfRecovery`, `sessionAfter`, `renewsSession`) or shape an answer stay by the plan's own rule. The folder is `endpoints/`, not `api/`: the `mobile-layout` e2e (and any route glob) blocks `**/api/**`, which matched `/src/api/*.ts` on the dev server and left the app blank.

## Evidence of Completion

- `make check`: exit 0 (frontend 2161 tests, backend 4632, landing 103); `/login` 144.7 of 147.5 KB.
- `pnpm --filter frontend test:e2e` (mock + chromium): 278 passed. Two earlier runs failed the two `mobile-layout` tests: that was the `src/api/` name above (`origin/dev` passed them, this branch did not); fixed by the rename.
- `pnpm docs:build && pnpm docs:verify`: passed (frontend index and architecture, shared index, csrf, how-backend-works, web-push, your-project, adding-a-feature; both locales).
- `make verify-modules`: 7 manifests match; `module-boundary.spec.ts` green. `base` project (`make new-project NAME=f6-check PROFILE=base`, vitest with the repo's `node_modules` linked): 1621 passed, only `vite-product.spec.ts` fails (the project name), as for any renamed project; no `modules/` folder, no import of a module API. A first base run found the knowledge-base request tests in `utils/__tests__/admin-query.spec.ts` importing the support module: they moved to `modules/support/__tests__/knowledge-base-api.spec.ts`.
- `grep "utils/api'"` over `src`, `eslint.config.ts`, modules and docs: empty. The UI-primitive import ban now names `@/endpoints`.
- Not clicked through in a browser.

## Notes for Next Session

- A new call: put it in `src/endpoints/<domain>.ts` only if it carries a transport option or shapes input / answer; otherwise call `callApi(contract, input)` where it is needed. A module's call goes in `modules/<name>/api.ts`.
