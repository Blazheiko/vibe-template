---
sidebar:
    group: backend
    order: 105
---

# Errors and responses

Every error that leaves the server has one shape: the HTTP body `{ status: 'error', code, message, reason?, details? }`; a WS reply carries the same body in `data` (an error of a controller or a middleware) or the envelope `{ code, message, reason?, details? }` in `error` (a transport error). `code` is the general class from [`ErrorCode`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/errors/error-codes.ts), `message` a text for the log and the developer, `reason` a machine code the client acts on or shows its own text for. How a service returns an error is in [Services](/en/backend/services#results-and-errors), how a controller answers it in [Controllers](/en/backend/controllers#error-mapping).

## The `reason` catalog

Every allowed `reason` is in [`shared/src/errors/reasons.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/errors/reasons.ts): the `ErrorReason` object (`as const`), grouped by domain, and the `ErrorReason` type, the union of its values. `CsrfRejectReason`, `CURRENT_SESSION_REASON`, `LOGOUT_RETRY_REASON` and `MFA_REASONS` (`shared/mfa`) are parts of the same catalog.

- **At compile time.** The helpers of [`errors.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/errors.ts) (`badRequest`, `unauthorized`, `forbidden`, `conflict`, `rateLimited`, …), `AppError`, `createWsErrorEnvelope` and `HttpError.reason()` accept only `ErrorReason`: a string put together from parts or passed in a `string` variable does not compile.
- **The response schema** `CanonicalErrorResponseSchema` keeps `reason: string`. If it restricted `reason` to the catalog, the response check (`RESPONSE_VALIDATION_CONTRACT=strict`) would turn an unknown code from a controller into a 500 before the transport, and the same code from a middleware would not.
- **At run time**: one check at the transport exits (below).

A service's internal signals never reach the wire and are not in the catalog: they are separate result variants. For example `issueTokenLocked` ([`one-time-token.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/one-time-token.ts)) takes `skip(user)`: `sendVerificationEmail` ([`email-verification-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/email-verification-service.ts)) returns `{ kind: 'already_verified' }` from it for an address already confirmed, as a value instead of a `badRequest` with a `reason`. Diagnostic reasons in the log (`reason` in log fields, a seed status) are free text and stay out of it too.

## The check at the exits

[`guardErrorReason(payload, { route, transport })`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/errors/error-reason-guard.ts) runs at every point where an error leaves the server:

| Exit                                                                                                                                                                     | What is checked                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP `sendResponse` ([server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts))                                      | a payload object with `status: 'error'`: errors of controllers, middleware (`csrf_guard`, `can:`, `auth_guard`), routes without a `ResponseSchema` |
| HTTP `sendErrorResponse`                                                                                                                                                 | the body of a thrown error (an `HttpError` with `reason()`)                                                                                        |
| WS `createWsErrorEnvelope` ([ws-error-envelope.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-error-envelope.ts)) | every transport envelope                                                                                                                           |
| WS dispatcher ([ws-api-dispatcher.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/ws-api-dispatcher.ts))                    | `data` and `error` of the reply on **every** path: the handler, middleware (`ws_can:*`), the rate limit, a thrown error                            |

The result is the same for a controller and a middleware, HTTP and WS: the status and `code` stay, the unknown `reason` is removed from the answer, and one `error` record "Error reason outside the catalog removed from the response" names the route, the transport, the code and the (truncated) value. In `normal` mode an unknown `reason` never causes a 500.

Modes: `normal` (the running server: remove and log) and `strict` (`guardErrorReason` throws `UnknownErrorReasonError` naming the route and the code and records the violation). The exits catch it through `guardErrorReasonAtExit`: the request still ends — HTTP `500 internal_error`, WS an `internal_error` envelope — and the exception goes to the log; a request never hangs. The setup file [`strict-error-reasons.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support/strict-error-reasons.ts) turns `strict` on for every Vitest suite (unit, PG, Redis), and after each test fails the one that left a recorded violation, whatever it asserted about the answer; a test of strict mode itself takes its violations with `takeErrorReasonViolations()`; tests of the runtime behaviour switch explicitly with `withErrorReasonMode('normal', ...)`. [`error-reason-exits.transport.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/error-reason-exits.transport.spec.ts) checks the boundary on a real uWebSockets.js server.

## Adding a code

1. Add the value to its `ErrorReason` group with a comment (status and when).
2. Add its row to the table below in both languages: [`error-reasons-doc.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/error-reasons-doc.spec.ts) compares it with the catalog.
3. Add the texts `errors.reason.<code>` to `packages/frontend/src/locales/{en,uk,pl}.ts`: `en` is checked by its type (`satisfies ErrorReasonTexts`), the others by [`error-text.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/error-text.spec.ts).

The frontend gets the text through [`errorText(t, answer)`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/error-text.ts): the text of the `reason` when this build's catalog has it, else the text of `errors.code.<ErrorCode>`, else a generic one. A code from a newer backend does not break the interface.

## Code table

| `reason`                     | Group           | Status and `code`         | When                                                                     |
| ---------------------------- | --------------- | ------------------------- | ------------------------------------------------------------------------ |
| `origin_mismatch`            | `csrf`          | 403 `csrf_invalid`        | Origin/Referer is not an allowed origin                                  |
| `token_mismatch`             | `csrf`          | 403 `csrf_invalid`        | the CSRF token did not match; the client fetches a fresh one and retries |
| `fetch_site_cross_site`      | `csrf`          | 403 `csrf_invalid`        | `Sec-Fetch-Site: cross-site`                                             |
| `fetch_site_invalid`         | `csrf`          | 403 `csrf_invalid`        | an unknown `Sec-Fetch-Site` value                                        |
| `session_revoked`            | `session`       | 401 `unauthorized`        | the session token was rotated after the request was let in               |
| `session_expired`            | `session`       | WS 401 `unauthorized`     | the WS connection's session is gone                                      |
| `current_session`            | `session`       | 409 `conflict`            | DELETE /account/sessions/:id for the current session                     |
| `logout_retry`               | `session`       | 503 `service_unavailable` | the session record is not deleted yet; the logout is repeated            |
| `rate_limit_exceeded`        | `rateLimit`     | 429 `rate_limited`        | the budget of the IP, route or connection is spent                       |
| `rate_limit_check_failed`    | `rateLimit`     | 503 `service_unavailable` | the rate limiter could not be asked                                      |
| `resend_cooldown_active`     | `rateLimit`     | 429 `rate_limited`        | an SMS code was sent recently; `Retry-After`                             |
| `too_many_attempts`          | `rateLimit`     | 429 `rate_limited`        | a mail budget of the address or account is spent                         |
| `token_required`             | `token`         | 400 `bad_request`         | a link without a token                                                   |
| `invalid_token`              | `token`         | 400 `bad_request`         | no such token                                                            |
| `expired_token`              | `token`         | 400 `bad_request`         | the token has expired                                                    |
| `used_token`                 | `token`         | 400 `bad_request`         | the token was used already                                               |
| `passwords_mismatch`         | `credentials`   | 400 `bad_request`         | the two new passwords differ                                             |
| `invalid_password`           | `credentials`   | 400 `bad_request`         | the password confirming an email link is wrong                           |
| `password_required`          | `credentials`   | 403 `forbidden`           | the email link of an account with a password needs it                    |
| `current_password_required`  | `credentials`   | 400 `bad_request`         | the step-up needs the current password                                   |
| `current_password_incorrect` | `credentials`   | 400 `bad_request`         | the current password is wrong                                            |
| `proof_unavailable`          | `credentials`   | 400 `bad_request`         | none of the requested proofs is available                                |
| `email_changed`              | `credentials`   | 409 `conflict`            | the account's address changed after the mail                             |
| `email_link_wrong_session`   | `credentials`   | 403 `forbidden`           | the link was opened in another session                                   |
| `no_pending_email`           | `credentials`   | 400 `bad_request`         | no address to confirm                                                    |
| `reauth_required`            | `mfa`           | 403 `forbidden`           | a fresh proof is needed; `details.proofs`                                |
| `sign_in_again_required`     | `mfa`           | 403 `forbidden`           | no proof is accepted here; sign in again                                 |
| `mfa_required`               | `mfa`           | 403 `forbidden`           | a staff role without the factor it needs                                 |
| `mfa_session_required`       | `mfa`           | 403 `forbidden`           | a staff session does not meet the MFA rule                               |
| `invalid_code`               | `mfa`           | 401 `unauthorized`        | the code or assertion is wrong                                           |
| `mfa_ticket_invalid`         | `mfa`           | 401 `unauthorized`        | the second-step ticket is gone or spent                                  |
| `mfa_ticket_used`            | `mfa`           | 401 `unauthorized`        | another request of the ticket finished the sign-in                       |
| `mfa_attempt_expired`        | `mfa`           | 401 `unauthorized`        | the attempt outlived its reservation; send the code again                |
| `mfa_completion_pending`     | `mfa`           | 503 `service_unavailable` | the sign-in is confirmed but not finished                                |
| `recovery_session`           | `mfa`           | 403 `forbidden`           | a recovery session on a route that does not allow it                     |
| `recovery_contact_required`  | `mfa`           | 409 `conflict`            | a verified email (or phone) is needed first                              |
| `mfa_required_for_role`      | `mfa`           | 409 `conflict`            | a staff role keeps its last factor                                       |
| `mfa_not_enrolled`           | `mfa`           | 409 `conflict`            | a staff role only for an account with a factor                           |
| `last_sign_in_method`        | `mfa`           | 409 `conflict`            | the account would be left without a sign-in method                       |
| `enrollment_not_found`       | `mfa`           | 400 `bad_request`         | no TOTP/passkey setup of this id                                         |
| `enrollment_used`            | `mfa`           | 409 `conflict`            | the passkey registration was finished with another key                   |
| `passkey_exists`             | `mfa`           | 409 `conflict`            | the key is registered already                                            |
| `passkey_limit`              | `mfa`           | 409 `conflict`            | the most passkeys allowed                                                |
| `oauth_link_revoked`         | `oauth`         | 400 `bad_request`         | the sign-in method was removed from the account                          |
| `oauth_link_wrong_session`   | `oauth`         | 403 `forbidden`           | the link was opened in another session                                   |
| `oauth_already_linked`       | `oauth`         | 409 `conflict`            | the provider account is linked to another user                           |
| `oauth_cross_site_start`     | `oauth`         | 403 `forbidden`           | another site started the sign-in                                         |
| `unknown_time_zone`          | `account`       | 400 `bad_request`         | an unknown IANA time zone                                                |
| `invalid_user_id`            | `admin`         | 400 `bad_request`         | an invalid user id                                                       |
| `last_admin`                 | `admin`         | 409 `conflict`            | no administrator would be left                                           |
| `identity_unverified`        | `admin`         | 409 `conflict`            | a staff role needs a verified email                                      |
| `invalid_cursor`             | `query`         | 400 `bad_request`         | the cursor is malformed, from another list or an older format            |
| `invalid_range`              | `query`         | 400 `bad_request`         | `from` is not before `to`                                                |
| `invalid_up_to`              | `query`         | 400 `bad_request`         | `upTo` is not a notification id                                          |
| `stale_revision`             | `record`        | 409 `conflict`            | the `revision` of the row is stale: it changed after it was read         |
| `channel_locked`             | `notifications` | 400 `bad_request`         | the channel is locked on                                                 |
| `channel_unavailable`        | `notifications` | 400 `bad_request`         | the channel is not offered for the category                              |
| `push_endpoint_not_allowed`  | `push`          | 400 `bad_request`         | the push service is not allow-listed                                     |
| `push_endpoint_too_long`     | `push`          | 400 `bad_request`         | the endpoint is longer than stored                                       |
| `push_subscription_limit`    | `push`          | 409 `conflict`            | the most push subscriptions allowed                                      |
| `support_rate_limited`       | `support`       | 429 `rate_limited`        | the message budget is spent                                              |
| `support_busy`               | `support`       | 429 `rate_limited`        | the previous message is still being answered                             |
| `support_budget_exceeded`    | `support`       | 429 `rate_limited`        | the daily AI budget is spent                                             |
