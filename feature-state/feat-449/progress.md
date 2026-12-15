# feat-449 — Листи через чергу

Spec: `docs/plan/template-simplification-f5-tasks.md`, section "feat-449". Depends on feat-448
(PR #1284, merged).

## State

- 2026-12-15: started on `origin/dev` @ 0c4a1465. `./init.sh` green: backend 322 files /
  4516 tests, frontend 150 / 2071, landing 6 / 103; format, typecheck, lint, bundle graph, cold
  start, drift green.
- 2026-12-15: implementation, tests and docs done; draft PR to `dev` (#1285). The "Mark done"
  archive commit is not made.
- 2026-12-15: review fixes of the independent review of #1285 on the same branch (see "Review
  fixes"). Still a draft.

## What changed

- **Token issuance.** `issueTokenLocked()` (`app/shared/auth/one-time-token.ts`) runs under
  `withTransactionResult` (rollback on `Result.err` and on a throw), keeps the row of
  `repository.create(...)` and runs `afterIssue(tx, { token, rawToken, user })` in the same
  transaction. `ITokenRepository.isPendingById(id, executor?)`: `used_at IS NULL AND expires_at >`
  the statement clock.
- **`app/shared/notifications/queued-email-service.ts`**: `sendQueuedEmail` (throw →
  `QueueJobError('transport_error')` without the SMTP text; configuration `Result.err` → `fail`
  `mail_not_configured`; validation → `fail` `invalid_message`), `defineTokenLinkEmailJob`
  (sensitive; `isPendingById` false → `done` `skipped_stale`), `issueTokenWithEmail` (mail
  configuration checked before the lock, the enqueue in `afterIssue`, `inTransaction` for the
  parent's `done`), `emailNoticeJob` (`email.notice`, not sensitive) and `enqueueEmailNotice`
  (mail off → nothing enqueued, one log line). `emailService.configurationError()` added.
- **Job types**: base `auth.password-reset-request`, `email.password-reset`
  (`password-reset-service.ts`), `email.verify-registration`, `email.verify-link`
  (`email-verification-service.ts`), `email.notice`; module `oauth.verify-link`
  (`features/oauth/oauth-link-mail-service.ts`, registered by `app/modules/oauth/queue-jobs.ts` at
  the `queue-jobs` slot, declared in `modules/oauth/module.json`).
- **The 8 `emailService.send` calls**, all moved:
    1. password reset link (`password-reset-service.ts`) → `email.password-reset`, enqueued by the
       worker of `auth.password-reset-request`;
    2. registration verification (`email-verification-service.ts` `sendVerificationEmail`) →
       `email.verify-registration`;
    3. email link verification (`sendLinkVerificationEmail`) → `email.verify-link`;
    4. OAuth link mail (`oauth-service.ts` `startMailedLink`) → `oauth.verify-link`;
    5. password reset notice (`password-reset-notice-service.ts`) → `email.notice`;
    6. MFA notice (`mfa-notice-service.ts`) → `email.notice`;
    7. sign-in method added (`shared/auth/sign-in-method-notice.ts`) → `email.notice` (dedupe key
       `sign-in-method-added:<user>:<provider>`);
    8. new sign-in (`shared/auth/new-sign-in-notice.ts`) → `email.notice` (dedupe key
       `new-sign-in:<user>:<session publicId>`).
- **Request side.** `requestPasswordReset`: after the throttles, no lookup and no lock; with the
  mail configured, `enqueue(auth.password-reset-request, { email }, { dedupeKey: email })`; any
  failure → the generic answer + a log. `sendPasswordResetEmailInBackground` removed;
  `sendPasswordResetEmail(userId)` kept (issue + enqueue). Registration awaits the issue + enqueue
  (`void` removed); the resend button awaits it; `sendLinkVerificationEmail` and the OAuth link
  answer the success of the enqueue (the configuration error, before any token, when the mail is
  off). The four notices are `async`, never reject, and are awaited by their callers.
- **Tests**: `test-support/inline-queue.ts` (an `enqueue` stand-in for unit specs: runs the job at
  once, or deferred for PG tests). New: `queued-email-service.spec.ts`,
  `app/queue/jobs/index.spec.ts`, `features/auth/email-queue.pg.test.ts` (15 tests),
  `afterIssue` cases in `one-time-token.spec.ts`, `passwordResetRequestJob` cases in the reset
  contract spec. Existing specs adapted (mocks of `isConfigured` / `configurationError` /
  `isPendingById`, partial `metautil` mocks so the job definitions parse their durations, a stub
  registry where `validateRuntimeConfig` is re-imported per test). The mail snapshots are
  byte-identical (rendered by the jobs now).
- **Docs** (both locales): `mail.md` (section "Mails through the queue" with the guarantees),
  `queue.md` (registered types; the keys now required in dev too), `auth.md`, `oauth.md`,
  `mfa.md`, `modules.md`; the ADR 0009 note (no exactly-once). `.env.example` comment on the keys.

## Deviations from the spec

- **Unverified sign-in (`auth-service.ts`, the `void resendVerificationAfterUnverifiedLogin`)
  stays detached.** The spec says await the issue + enqueue before the answer, but the right
  password of an unverified account must answer exactly like a wrong one, in time too; awaiting the
  throttle reads, the token transaction and the insert would make that answer slower (an oracle for
  "account exists, password right"). The work now ends in a durable enqueue; only a restart in that
  moment loses that one mail. Recorded in `auth.md`.
- **MFA second step** (`mfa-sign-in-service.ts` `onEffects`): the core's hook is synchronous
  (`vendor/types/types.d.ts`), so `notifyNewSignIn` / `announceMfaChange` are `void` there (they
  never reject and enqueue right after). Changing a `vendor/` contract was out of scope.
- **Notices with `tx`**: all four are called after their change committed, so none takes the
  caller's transaction (the spec's "otherwise after the commit, awaited" case).
- **`email.notice` payload** is the rendered mail (address, subject, text, html), not a user id:
  rendering in the worker would need the renderers of three domains in one handler. Since the
  review the job is `sensitive` (sealed at rest, cleared once done or dead).
- **Dedupe of notices**: only the new sign-in (one per session). The sign-in method notice had a
  `<user>:<provider>` key; the review showed it could hide a second, foreign identity of the same
  provider, so it was dropped (see Review fixes).
- **`queue:retry` of a dead token mail**: covered by the PG test (`payload_cleared`), not as a
  separate CLI run.

## Review fixes (independent review of #1285)

1. **Live backend without queue keys (IMPORTANT), fixed.** `scripts/prod-local.sh` exports a
   throwaway `QUEUE_PAYLOAD_KEYS` / `QUEUE_DEDUPE_KEY` (as `prod-smoke.sh` does) only when neither
   the environment nor `packages/backend/.env` has one. Every live Playwright config starts the
   backend through this script, so `playwright.live.config.ts` itself needed no change (setting the
   keys there would override a developer's `.env` keys). No workflow change. Proof: the live suite
   with the keys absent from both the environment and a temporary `.env` (negative control: `node
dist/index.js` with that `.env` refuses to start and names `make queue-keys ARGS=--write`). That
   run also exposed a race in `e2e-live/registration.spec.ts` (the early login retired the first
   token before the worker sent it, so the queue skipped it as stale; the first green run was luck):
   the spec now waits for the first mail before the login. 47 passed.
2. **Sign-in method dedupe (IMPORTANT), fixed.** The dedupe key is gone (a link is committed once;
   two notices are two links). Spec: two identities of one provider → two notices, no dedupe key.
3. **Key errors and `make env` (MINOR), fixed.** The refusal ends with "generate them with `make
queue-keys ARGS=--write` (pnpm --filter backend queue:keys --write)". `scripts/env-init.mjs`
   (`make env`) adds `QUEUE_PAYLOAD_KEYS` / `QUEUE_DEDUPE_KEY` to an existing `.env` when they are
   missing or empty (an empty line filled in place, a missing one appended, other lines untouched;
   tests). `.env.example`, the Makefile help, `reference/make.md` and `queue.md` say so. Keys are
   not derived from APP_KEY.
4. **`email.notice` sensitive (MINOR), fixed.** `sensitive: true`; specs, the PG test (payload
   `{ v, ct }`, no address in the row, `null` after done) and the docs (uk + en).
5. **Stale test reference (nit), fixed.**
6. **`sendPasswordResetEmail` (nit), removed.** Its specs and PG tests use the real path: the
   request job's handler, or the public request plus a worker pass. Mail snapshots unchanged.
7. **Registry stub ×5 (nit), replaced by a seam.** `validateRuntimeConfig({ queueJobs })` takes
   the registry from `src/index.ts`; the config check does not import the job graph, and the five
   spec stubs are gone. `app/queue/jobs/index.spec.ts` pins that the real registry requires the
   keys everywhere.
8. **Mail-off tests (gap), added.** PG: a password reset by link and a login's new sign-in notice
   with the mail off write no job and do not throw; change-password with the mail off succeeds with
   no job (`reauth-and-reset-links.pg.test.ts`).

## Evidence of Completion

After the review fixes:

- `make check`: exit 0. Backend 324 files / 4543 tests, frontend 150 / 2071, landing 6 / 103;
  format, typecheck, lint (3 pre-existing warnings in untouched frontend e2e specs), bundle graph,
  cold start, migration drift, module and skill checks green.
- `make test-pg` (throwaway `pgvector/pgvector` PG 16 on :5440, Redis on :6390): 86 files / 797
  tests passed, 0 skipped.
- `make test-redis` (Redis on :6390): 26 files / 259 tests passed, 0 skipped.
- `pnpm --filter frontend test:e2e`: 278 passed.
- `pnpm --filter frontend test:e2e:live live` with no queue keys in the environment or `.env`:
  47 passed.
- `node --test scripts/env-init.test.mjs`: 6 passed.
- `make prod-smoke` (SMOKE_HTTPS_PORT=8453): every check passed (registration, the verification
  mail through the queue to Mailpit, confirmation, sign-in).

Before the review: make check 324 / 4542; test-pg 86 / 794; test-redis 26 / 259; test:e2e 278;
live 47 (that run had keys in `.env`).

- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Profile `base` (`.github/scripts/profiles.sh new base` + `check`): `make check` exit 0 in the
  generated project (backend 277 files / 3863 passed, 20 skipped module samples; frontend 126 /
  1535 + 3 skipped; landing 6 / 103); its registry has no `oauth.verify-link`
  (`app/queue/jobs/index.spec.ts` pins this both ways).

### Golden path by hand

Backend from the worktree on :3311 against PostgreSQL :5440 (`feat449_app`, migrated), Redis
:6390, Mailpit on :1126 (SMTP) / :8126 (UI), the worker on.

- Registration of a new address: 200, one `email.verify-registration` job `done`, the mail
  "Confirm your email" in Mailpit.
- `forgot-password` for an existing and a missing address: the same body and status (200), two
  `auth.password-reset-request` jobs `done` (the missing one logged with note `no_account`), one
  `email.password-reset` `done`, one mail "Reset your password" in Mailpit. Payloads and dedupe
  keys cleared after `done`; no `token=` anywhere in the server log.
- Mailpit stopped, then a registration: 200; the job `pending`, `attempts = 1`,
  `last_error = transport_error`; Mailpit started: the job `done` at attempt 2, the mail arrived.
- Mailpit stopped, two `forgot-password` requests for one address; Mailpit started: both mail jobs
  `done` (one logged `skipped_stale`); Mailpit holds one reset mail.
- Server restarted with `SMTP_ENABLED=false`: `forgot-password` (existing and missing) answers the
  generic message; registration succeeds ("Verification email not enqueued", reason logged); no
  job and no reset token written.
- Timing (spec): the worker off (`QUEUE_ENABLED=false`, so it cannot load one group), throttles
  raised, `TRUST_PROXY` from localhost with a distinct `X-Forwarded-For` per request, a fresh
  session per request, 250 pre-created accounts vs 250 unique missing addresses, interleaved,
  queue empty at the start, 20 warm-up requests not counted. Medians of the POST: existing
  2.47 ms (p10 1.99, p90 4.06), missing 2.42 ms (p10 2.00, p90 4.24); one distinct response body.
  No measurable difference.

## Notes for Next Session

- Review, then the archive commit (row to `docs/history/features-archive.json`, this folder
  removed). An existing `packages/backend/.env` without the queue keys no longer starts:
  `pnpm --filter backend queue:keys --write`.
