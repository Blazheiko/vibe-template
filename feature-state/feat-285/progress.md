# feat-285 · Shared UiModal

Tasks T39–T44 of [docs/plan/frontend-tasks.md](../../docs/plan/frontend-tasks.md). Branch `feat/fe-ui-modal`, owner Blazheiko.

## State

T39–T41, T43, T44 done; T42 done for four of the five dialogs, `AuthModalShell` left on purpose (below). Ready for review.

## Changes

- **T40** (own commit, before any markup change). `e2e/mock/support.ts` finds the auth modals by role and name (`getByRole('dialog', { name: 'Create Account', includeHidden: true })` for register, the other dialog for login — its title changes with its step); `.modal-overlay.show` checks became `getByRole('dialog')` counts, `toHaveClass(/show/)` became `toBeVisible`/`toBeHidden` (`login`, `register`, `locale`, `modal-state`, `modal-keyboard`, `mobile-layout`, `e2e-live/registration`). Green on the old markup: 55 passed.
- **T41.** `src/components/ui/UiModal.vue`: backdrop, panel, `role`, `aria-modal`, `aria-labelledby` (its title, or the `titleId` it gives to the `header`/default slots), `aria-describedby`, `aria-busy`, `useModalDialog`, sizes `sm`/`md`/`lg`, layers `base`/`top` (`--z-modal: 2000`, `--z-modal-top: 2100` in `styles.css`), `dismissible`/`busy`. `ConfirmDialog.vue` → `ui/UiConfirmDialog.vue` on it (imports in ActiveSessions, PasskeyList, SignInSecurity, AdminKnowledgeBaseView); `AvatarEditorModal` on it with its own header. ESLint: `src/components/ui/**` imports no `@/stores/*`, `@/utils/api*`, `shared*`.
    - Not done as the plan put it: `Teleport`. The dialogs are mounted where they are used and the overlay is fixed and on its own layer; a teleport would also take the content out of the wrapper the unit tests query.
- **T42.** `ReauthDialog` (layer `top`: it opens over another modal), `RoleChangeDialog`, `MfaResetDialog`, `AdminUserDetailModal` on `UiModal` (their `h2` stays in the content through an empty `#header`).
    - **Left: `AuthModalShell`.** The sign-in and register modals stay mounted and are shown by a class (with the blur, safe-area padding and the slide of their own); `UiModal` is mounted while shown. Moving them changes both how they look and when their forms unmount, under the largest group of e2e specs; that is a step of its own (the e2e selectors are already ready for it, T40).
- **T43.** `ui/__tests__/UiModal.spec.ts` (5: name and description, alertdialog and size, Escape/backdrop and their `dismissible`/`busy` guard, a header slot keeps the name, the focus returns to the opener), `UiConfirmDialog.spec.ts` (moved, 3).
- **T44.** `src/components/ui/README.md`: the rules of the layer.

## Evidence of Completion

- `pnpm --filter frontend test:e2e`: 149 passed (the converted dialogs: admin roles, MFA reset, user details, account avatar, passkeys/reauth, knowledge base).
- Unit: `vitest src/components src/views`: 208 passed.
- `make check`: exit 0 (frontend 1086 tests, backend 3989; `check-cold-start-budget: /login max 179.1 KB (uk)`), with the machine at load 40–64 from other processes.

## Review fix

- CI e2e-live on #936 failed in `account-profile.spec.ts:170`: it found the admin user card by `.online-modal`, the class of the old panel. It now finds it by role and name (`getByRole('dialog', { name: 'User Details' })`); no other spec uses a class of the replaced frames (searched e2e, e2e-live, e2e-security, e2e-visual).

## Notes for Next Session

- Next feature for this owner: `feat-286` (UserAccount split), then `feat-287`.
- Follow-up to propose: `AuthModalShell` on `UiModal` (a `feat-XXX` of its own).
