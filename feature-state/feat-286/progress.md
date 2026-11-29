# feat-286 · UserAccount decomposition

Tasks T45–T49 of [docs/plan/frontend-tasks.md](../../docs/plan/frontend-tasks.md). Branch `feat/fe-account-decompose`, owner Blazheiko.

## State

All tasks done; ready for review.

## Changes

- **T45.** `test:visual` baselines taken on `main` (`1b0939c2`) before any change; a rerun without changes: 28 of 28 equal.
- **T47** (one commit, the split as a pure move). `UserAccount.vue` 1245 → 64 lines, a container of `components/account/`: `AccountAvatarSection` (avatar, identity, email confirmation, the editor), `AccountProfileForm`, `AccountPasswordSection`, `AccountSignInMethods`, `AccountContactLinking`, `AccountAppearanceSettings`, `AccountPushSettings`; `SignInSecurity`, `ActiveSessions`, `NotificationPreferences` stay where they were. Each section owns its state, requests and messages; `useSignInAgain` is shared. The page's scoped styles moved to `account-sections.css`, which each section uses with `<style scoped src>`, so every rule applies to the same elements as before. The sign-in methods and push sections load on mount: the page renders them only outside a recovery session, which the old immediate `watch(inRecovery)` amounted to.
    - One visible change on purpose: the answer to "resend the verification email" is shown next to its button (`AccountAvatarSection`); it used to land in the password section's message.
- **T46** (after the split). `ui/UiButton.vue` (`primary`/`secondary`, `type="button"` unless `submit`, `loading`) for every button of the sections that had `.primary-button`/`.secondary-button` (8); `ui/UiField.vue` for the three profile form fields (the name error keeps its id `profile-name-error` and test id). Styles are the page's own, moved, so nothing changes visually. Not created: `UiInput`, `UiBadge` — no screen needs them yet (rule 5 of `ui/README.md`, updated).
- **T48/T49.** below.

## Evidence of Completion

- `test:visual`: 28 of 28 equal to the `main` baseline after the split and again after the primitives.
- `pnpm --filter frontend test:e2e`: 149 passed after each step (account profile, passkeys, MFA, avatar specs included).
- Unit: 1086 after the split; `UiButton.spec.ts` (3), `UiField.spec.ts` (3) added.
- `make check`: exit 0 (frontend 1092 tests, backend 3989). `UserAccount.spec.ts` found the password button by its `primary-button` class; it finds it by its text now.

## Notes for Next Session

- Next feature for this owner: `feat-287`.
