# feat-352 progress

Plan: `docs/plan/register-identifier-plan.md` (Р2, Р3). Tasks: `docs/plan/register-identifier-tasks.md`
(B0–B10). Branch: `feat/feat-352-register-form` from `origin/dev` @ `aad0e3d6` (start PR #1132;
feat-351 done in #1131).

## Current state

- B0: registry PR #1132 merged (`in_progress`), worktree `../itvibe-feat-352`, `./init.sh` green.
- B1–B8 done, one commit each (plus a live-config comment and a docs-table format fix);
  B9 checks below; ready for review.

## Decisions taken while implementing

- B4: the form state and `useRegisterPhone` live in `RegisterForm.vue` (the code step is a child
  shown over a `v-show` of the form), not in `AuthModals.vue`: "Back" keeps what was typed, and
  the modal resets everything by remounting the form (`:key`). On unmount the form resets the
  phone flow (its epoch) and ignores late `registerEmail` answers, so a late answer of a closed
  modal opens and navigates nothing. `RegisterMode` is `'loading' | 'form'`.
- B4: `authApi.sessionCheck` calls `GET /main/init` with `csrfRecovery: 'public'`: a 401 there
  is the answer (anonymous), not a lost session for `App.vue` to recover.
- B3: the same number with an unconfirmed, unexpired code goes straight back to the code step
  (no new SMS, no 429 from the resend cooldown).
- B6: also removed `auth.phone`, `challengeId`, `expiresAt` and the `.callout` styles: only the
  old phone flow used them (it printed the challenge id).
- B7: the contrast check of the outlined button moved to "Send a new code" on the code step.
- Not done: a positive unit test of the OAuth redirect after consent (jsdom cannot assign
  `window.location`); the existing behaviour of `SocialAuthButtons intercept-click` is reused
  unchanged and the negative case (no consent, no redirect) is tested.

## Baseline (B0, `./init.sh` on `aad0e3d6`)

- `make check` green. Unit tests: backend 279 files / 4171 tests, frontend 137 / 1955,
  api-playground 12 / 129, landing 6 / 103.
- `e2e-visual` references taken on the base commit with `CI=1 pnpm test:visual
--update-snapshots` (local only, `e2e-visual/__screenshots__/` is git-ignored); machine:
  macOS (Apple Silicon), Chromium of Playwright 1.64.1.

## Evidence of Completion

All on the worktree, macOS, Node 24.

- `make check`: exit 0. backend 279 files / 4171 tests; frontend 141 / 2016; api-playground
  12 / 129; landing 6 / 103; shared 168 pass 0 fail 0 skipped; documentation 26; scripts 140.
  Cold start `/login`: en 127 891 B, uk 138 721 B, pl 137 521 B gzip, budget 140 000 B.
- `CI=1 pnpm --filter frontend test:e2e`: 370 passed; 82 failed, all Firefox projects that
  cannot launch on this machine ("Could not find profile folder"). chromium, webkit, Mobile
  Safari, mock, mock-webkit, sentry green.
- CSP and the other `e2e-extra` suites by hand on the branch:
  https://github.com/Blazheiko/vibe-template/actions/runs/47670468784 (head `ded0ae5e`) — csp,
  security, stale-build success (the later commits are a comment and a docs format fix).
- Live suite (real backend, PostgreSQL, Redis, mail sink) through a temporary copy of
  `playwright.live.config.ts` on a database of its own (`vibe_e2e_live` of this machine is out of
  step with the migrations: "email_link_verifications_expires_at_idx already exists"; not
  touched): `registration.spec.ts` 5/5 (register by email, confirm the link, sign in); the whole
  base suite 46 passed, 1 failed: `staff-mfa.spec.ts` "an MFA reset by the admin closes the open
  admin tab", which fails the same way on the baseline `aad0e3d6` (checked out, rebuilt, run).
  The temporary config and databases were removed.
- `e2e-visual` against the references of the base commit (same machine): 58 equal, 6 differ as
  intended: `register` ×4 (the one form instead of the choice step) and `home` ×2 (the logo is
  there at once; the reference caught it mid-typewriter, so the card below moved).
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- `git grep -n "RegisterEmailForm\|RegisterPhoneFlow\|registerMode === 'choice'" --
packages/frontend/src`: empty.

### Manual golden path (a real browser on the real backend: `prod-local.sh` on port 3100,

`AUTH_PHONE_ENABLED=true`, `AUTH_SMS_PROVIDER=fake`, not strict, a throwaway database
`vibe_feat352_manual` and Redis prefix, both removed afterwards)

- `/`: the logo "VIBE" is whole at once, no cursor.
- `/register`: one form labelled "Email or phone", no choice step; a number without "+" gets
  the hint; a number sends the code; "Back" keeps the number; the same number goes back to the
  code without a new SMS; code 123456 → signed in on `/dashboard`.
- The same number again in a fresh browser: code → 409 → the sign-in opens with the number.
- Sign-in by that number and password → `/dashboard`.
- An email in the same form: the button reads "Create Account"; registration signs in.
- Not reproduced by hand: a 422 from `complete` after a confirmed code (the client checks the
  password with the server's limits and stops before any SMS); covered by
  `e2e/mock/register.spec.ts` "422 on complete" (a stubbed 422, then only `complete` again) and
  `useRegisterPhone.spec.ts`.

## Notes for Next Session

- Worktree: `../itvibe-feat-352` (the main checkout carries someone else's change to `AGENTS.md`
  and a dev server on 5173: run e2e with `CI=1`).
- Firefox projects cannot launch on this machine ("Could not find profile folder").
