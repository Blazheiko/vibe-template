---
sidebar:
    group: integrations
    order: 20
---

# Mail

The backend sends emails over SMTP using [nodemailer](https://nodemailer.com/). The channel is disabled until the `SMTP_*` variables are set: the list and default values are described in [Configuration](/en/backend/configuration). Push notifications are described separately: [Web Push notifications](/en/backend/web-push-notification).

## Transport

The [`email-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/email-service.ts) service creates a single lazy `nodemailer` transport (`createTransport`) with `host`, `port`, `secure`, optional `requireTLS`/`ignoreTLS` and `auth` (only if both `SMTP_USER` and `SMTP_PASSWORD` are set). The settings come from [`config/mail.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/mail.ts).

The public API is the `emailService` object:

- `isConfigured(): boolean` — whether the configuration check passed;
- `send(input: SendEmailInput): Promise<AppResult<SendEmailOutput>>` — returns a `Result` (`better-result`), does not throw exceptions.

`SendEmailInput` supports `to`, `cc`, `bcc`, `replyTo` (a string, `{ email, name? }` or an array), `subject`, `text`/`html`, `from` and `attachments`. If `from` is not set, `SMTP_FROM_NAME <SMTP_FROM_EMAIL>` is used; if `replyTo` is not set, `SMTP_REPLY_TO` from the config is used.

## Behavior when SMTP is disabled

Mail is **not replaced with logging**. Before every send, `send()` checks the configuration and, on failure, writes a `logger.warn` and returns `Result.err(internalMessage(...))`. Possible reasons:

- `Email service is disabled` — `SMTP_ENABLED` is not `true`;
- `SMTP_HOST is not configured`;
- `SMTP_FROM_EMAIL is not configured`;
- `SMTP_USER and SMTP_PASSWORD must be configured together`.

Next, the input is validated (empty `subject`, neither `text` nor `html`, an empty recipient list, an empty sender) — this is a `badRequest`. An SMTP failure is thrown as an exception ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)). Success is logged as `Email sent` with `messageId`, `accepted`, `rejected`; the addresses in that entry are masked (`maskEmailForLogs`), while the caller gets them as they are. `configurationError()` returns the reason of the check above, or `null`.

What the application does when the mail is off is decided **before** anything is enqueued (see [Mails through the queue](#mails-through-the-queue)): the public "forgot password" still answers its generic message, a request that waits for a link (linking an email, the OAuth link) answers the configuration error without issuing a token, the mail after registration and the notices are skipped with one log line, and the action itself (registration, sign-in, password change) succeeds.

## Mails through the queue

No request sends a mail itself: every one of the eight sends of the application goes through the [job queue](/en/backend/queue) (feat-449). A request enqueues a job; the worker sends it and retries a transport failure with a growing delay. A committed job survives a restart, and an SMTP failure no longer decides an HTTP answer.

| Job type                      | What it sends                                                                                                                                                            | Enqueued by                                                                                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.password-reset-request` | nothing itself: issues the reset token and enqueues `email.password-reset`                                                                                               | `POST /api/auth/forgot-password`, for any address ([`password-reset-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/password-reset-service.ts))                                     |
| `email.password-reset`        | the reset link                                                                                                                                                           | the request job above                                                                                                                                                                                                                        |
| `email.verify-registration`   | the registration link                                                                                                                                                    | registration, `resend-verification-email`, a sign-in of an unverified account ([`email-verification-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/email-verification-service.ts)) |
| `email.verify-link`           | the link that confirms an address added to an account without one                                                                                                        | `link-email/start`, the first address of an OAuth account and its resend                                                                                                                                                                     |
| `oauth.verify-link`           | the "link provider" email (module `oauth`, [`queue-jobs.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/oauth/queue-jobs.ts)) | the OAuth callback that found an account with the address ([OAuth](/en/backend/oauth#linking-by-email))                                                                                                                                      |
| `email.notice`                | a security notice without a token: password reset, a change of the second factors, a sign-in method added, a new sign-in                                                 | the four notices, after their change committed                                                                                                                                                                                               |

**A mail with a token.** The token and its job are written in **one transaction** ([`issueTokenWithEmail`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/queued-email-service.ts) over `issueTokenLocked`, whose `afterIssue` runs in the token's transaction, committed by `withTransactionResult`): a failure on the way (a refusal on the locked row, the insert, the enqueue) rolls both back, and the earlier link stays valid. The mail configuration is checked first, before the user's row is locked. These jobs are `sensitive`: the raw token, the address and the render data are encrypted at rest and cleared once the job is done or dead. Before it sends, the job checks that its token is still pending (`isPendingById`: not used, not expired by the database clock); a token retired or expired meanwhile ends the job `done` with the note `skipped_stale` and no mail.

**The public "forgot password"** takes the same path for an existing and a missing account: after the limits the request neither looks the account up nor locks anything; it enqueues `auth.password-reset-request` (`sensitive`, the dedupe key the HMAC of the normalised address: one open request per address) and answers the generic message, also when the enqueue fails (logged). The worker looks the account up: none, or one without an address, ends `done` with `no_account`. Otherwise the token, its mail job and the `done` of the request commit together, checked against the claim token (`completeJobIn`): a crash after the commit leaves the request done and no second token; an attempt taken over before it leaves nothing.

**What a job does with the answer of `send()`:** a throw (the transport) is retried (`transport_error`); a configuration error is `dead` at once with `mail_not_configured`; a mail the service refuses (subject, content, recipient) is `dead` at once with `invalid_message`. `last_error` and the logs hold the code only, never the SMTP text, the link or the address.

**Notices** (`email.notice`) carry the rendered mail (no link that acts on the account, but the address and, for a new sign-in, the IP and the browser: the job is `sensitive`, sealed at rest and cleared once done or dead) and are enqueued after their change committed, awaited by the action except the MFA second step, whose hook of the core is synchronous. With the mail off nothing is enqueued and one line is logged. A new sign-in is one open notice per session (dedupe key `new-sign-in:<user>:<session>`); the other notices have no dedupe key: two of them are two events (an account may link two identities of one provider, and the second notice must not hide behind the first).

::: warning No "exactly one mail"
Delivery is at least once. A committed job is sent while the worker processes it with attempts left and the token is still valid when checked; a downtime longer than the token's TTL or spent attempts give `skipped_stale` or `dead` without a mail, and the user asks again. A stale mail is skipped by the state at the moment of the check only: the token may be retired right after it, two attempts (after a takeover) may both see a valid token, and when the SMTP server accepted the mail but `done` was not written the mail goes again with the same one-time link. A `dead` mail with a token is not retried by hand (`queue:retry` refuses: its payload was cleared); a new request makes a new token. See [ADR 0009](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0009-job-queue-on-postgres.md).
:::

## Which emails are sent

There are no template files and no i18n: the subject, `text` and `html` are built in code, in English. The markup lives in one place — `renderBrandedEmail` in [`email-templates.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/email-templates.ts) (the `EMAIL_BRAND` palette; `escapeHtml` escapes every field: the name, the link, as well as `preheader`, `eyebrow`, `title`, `intro`, the button text and `footer`, because a caller may insert external data into them, as the OAuth link email inserts the name from the provider profile into `intro`, feat-108); each of the functions below only passes the wording and the action type (a button with a fallback link, or a single link). The email is pinned byte for byte by the files in [`__snapshots__`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/auth/__snapshots__).

**Names in emails** (feat-203). Escaping keeps a name from becoming markup, but mail clients turn anything that looks like an address into a link on their own, and the plain-text part keeps line breaks. A name is text somebody typed, and that somebody need not be the owner of the mailbox: registering another person's address with a "name" like "your account is locked, sign in at …" made the product send that sentence in its own name. So three rules apply. An email to an address **nobody has confirmed yet** (email verification, linking a new address) greets nobody by name. An email to an account's address (password reset, OAuth link) greets by name only when the account's address is confirmed (`mailAddresseeName`). And any name that is quoted after all, including the provider's profile name in the OAuth link email, passes `mailSafeDisplayName`: no sign of a link or an address (`/`, `:`, `@`, `\`, `www.`, a domain ending), no control characters, one line, at most 60 characters; otherwise it is not quoted at all. `renderBrandedEmail` applies this check to the greeting itself, whoever calls it.

| Email                                                                    | Template function        | Where it is called                                                                                                                                                                                       |
| ------------------------------------------------------------------------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Email confirmation ("Confirm your email")                                | `buildEmailContent`      | [`email-verification-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/email-verification-service.ts)                                             |
| Linking a new email to the account                                       | `buildLinkEmailContent`  | [`email-verification-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/email-verification-service.ts)                                             |
| Password reset                                                           | `buildResetEmailContent` | [`password-reset-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/password-reset-service.ts)                                                     |
| Linking an OAuth provider to the account ("Link GitHub to your account") | `renderOAuthLinkEmail`   | [`oauth-link-mail-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-link-mail-service.ts), see [OAuth](/en/backend/oauth#linking-by-email) |

Each function renders in the worker, from the job's payload. The links in the emails contain the raw token, while only its hash is stored in the DB (the job keeps the raw token encrypted until it is done or dead). Flow details are in [Authentication](/en/backend/auth#sign-in-methods).

## Test email: `mail:test`

The [`send-test-email.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/send-test-email.ts) script (`tsx`, loads `.env` via `dotenv/config`) sends a simple email through the same `emailService`:

```bash
pnpm --filter backend mail:test you@example.com "Optional subject"
```

Without a recipient, the script prints usage and exits with code `1`. On error it prints `Failed to send test email: <reason>` (for example `Email service is disabled`) and also returns `1`; on success it prints the `Message ID` and the accepted recipients. See also [Scripts](/en/reference/scripts).

Unit tests for the service — [`email-service.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/email-service.spec.ts).

## Local testing

[`docker-compose.yml`](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) has a `mailpit` service that catches every outgoing email: SMTP on `127.0.0.1:1025`, the web UI at `http://localhost:8025`. Start it (`make services-up` or `pnpm services:up`; only it — `make services-up ARGS=mailpit`), set `SMTP_ENABLED=true`, `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `SMTP_REQUIRE_TLS=false`, `SMTP_IGNORE_TLS=true`, `SMTP_FROM_EMAIL=noreply@example.com` without a login/password, and check with `pnpm --filter backend mail:test you@example.com`. The application container of the `app` profile is already configured for `mailpit`.

Unit tests: `pnpm --filter backend test`.
