# feat-283 · Native dialogs to contextual UX

Tasks T27–T31 of [docs/plan/frontend-tasks.md](../../docs/plan/frontend-tasks.md). Branch `feat/fe-native-dialogs`, owner Blazheiko.

## State

All tasks T27–T31 done; ready for review.

## Changes

- **T28.** `ConfirmDialog.vue` gets `variant` (`danger`, the look it always had, or `primary`) and `busy` (both buttons disabled, `aria-busy`, Escape and the backdrop ignored). `AdminKnowledgeBaseView.vue` deletes through it (`danger`, `busy` while the request runs) instead of `window.confirm`; texts `adminKb.*` (en/uk/pl), the untranslated `Delete "…"?` is gone.
- **T29.** `UserAccount.vue`: a rejected avatar file (too big, not an image) is explained under the avatar (`role="alert"`, linked to the avatar button with `aria-describedby`), cleared on the next choice; the file input is reset so the same file can be chosen again.
- **T30.** `MenuButton.vue`: when `logoutSession()` answers that the server kept the session (`kept`, Р13), the menu stays open with a `role="status"` line (`auth.logoutUnfinished`) and Logout tries again; `unknown` leaves as before. The toast placeholder comment of `App.vue` is gone.
- **T31.** `no-alert: 'error'` for `src/**` (not the tests).

## Evidence of Completion

- `make check`: exit 0 before merging `main` (frontend 1059 tests). After merging `main` (feat-284; the `adminKb`/`notFound` locale sections conflicted, both kept): frontend 1081 passed; a backend uWS timing test failed in two runs (a different one each time: upload limits, onWritable backpressure) while another project's lint kept the machine at load 35–53; each passes alone. This feature touches no backend code; CI is the evidence for it. `AdminKnowledgeBaseView.spec.ts` mounts with i18n and confirms in the dialog instead of stubbing `window.confirm`.
- New tests: `ConfirmDialog.spec.ts` (3: default as before, `busy`, `variant`); `e2e/mock/admin-knowledge-base.spec.ts` (new: Escape cancels with the focus on Cancel; a confirmed delete sends one DELETE and the dialog waits, Escape ignored, while it runs); `e2e/mock/logout-kept.spec.ts` (503 `logout_retry` on all 4 tries → status, still on the page; then a successful sign-out → `/login`); `account-profile.spec.ts` + the avatar errors.
- `pnpm --filter frontend test:e2e`: 145 passed.

## Notes for Next Session

- Next feature for this owner: `feat-282` (CSS cleanup).
