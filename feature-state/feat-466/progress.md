# feat-466: useApiForm

Task list: docs/plan/template-simplification-f6-tasks.md (section feat-466).

## State

- Done 2026-12-16: `composables/useApiForm.ts` (+ `getValidationIssues` in `utils/response-normalizer.ts`); pilot: `RoleChangeDialog.vue` and `MfaResetDialog.vue`. `adminUsersApi.setRole` / `resetMfa` removed (no other caller).
- Contract: `{ busy, formError, fieldErrors, submit, reset }`; `submit(input, { around })` returns `success | error | ignored`. Reauth stays in the dialogs (`around: run => withReauth(run)`); `busy` holds through the step-up dialog.

## Evidence of Completion

- `make check`: exit 0 (frontend 2148 tests, backend 4632, landing 103); `/login` 143.5 of 147.5 KB.
- `pnpm --filter frontend test:e2e` (mock): 278 passed on the second full run. The first run had one failure, `app-header.spec.ts:190` (/support -> Back, landed on /dashboard); alone it passed 8 x 28 runs, so it is a load flake, not the dialogs.
- `useApiForm.spec.ts` 13 tests: busy, double submit, field issue, `path === ''`, unknown path, no issues, business reason via `errorText`, errors cleared, `reset()`, scope stop, and `around` with `withReauth` (success after the dialog, cancel, sign in again).
- Dialog regressions: `RoleChangeDialog.spec.ts` (+3: reauth success keeps the form busy and sends twice, cancel shows the refusal, sign-in-again) and a new `MfaResetDialog.spec.ts` (6).
- `useProfileSave` and `AccountPasswordSection` are not touched (not pilots).
- Golden path by hand: not clicked in a browser; admin e2e (`admin-mfa-reset`, `admin-roles`, `admin-users`, `admin-staff-mfa`: 16) run the dialogs.

## Notes for Next Session

- `fields` option: pass the field names of the form so an issue for any other path goes to `formError`. A caller that needs a text for a business `reason` passes `errorText`; the reason itself is in `result.error.reason`.
