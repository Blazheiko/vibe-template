// The catalog of every `reason` an error answer may carry, over HTTP and WebSocket: a
// machine-readable refinement of `code` the client acts on or explains. The backend's error
// helpers accept only these values, and the transport drops any other one before it leaves
// the server (vendor/utils/errors/error-reason-guard.ts). Diagnostics that only reach the
// logs are free text and stay out of it. No runtime ArkType here: the frontend imports
// `shared/errors`.

export const ErrorReason = {
    /** 403 `csrf_invalid` from csrf_guard. Only `token_mismatch` is cured by a fresh token. */
    csrf: {
        originMismatch: 'origin_mismatch',
        tokenMismatch: 'token_mismatch',
        fetchSiteCrossSite: 'fetch_site_cross_site',
        fetchSiteInvalid: 'fetch_site_invalid',
    },
    session: {
        /** 401: the session's token was rotated after the request was let in. */
        revoked: 'session_revoked',
        /** WS 401: the connection's session is gone; the client asks for a new WS token. */
        expired: 'session_expired',
        /** 409 for DELETE /account/sessions/:id naming the session that asks. */
        current: 'current_session',
        /** 503 for POST /auth/logout whose session record could not be deleted yet. */
        logoutRetry: 'logout_retry',
    },
    rateLimit: {
        /** 429: the request budget of the IP, the route or the connection is spent. */
        exceeded: 'rate_limit_exceeded',
        /** 503: the rate limiter could not be asked. */
        checkFailed: 'rate_limit_check_failed',
        /** 429: an SMS code was sent recently; `Retry-After` says when another may be. */
        resendCooldownActive: 'resend_cooldown_active',
        /** 429: a mail budget of the address or the account is spent. */
        tooManyAttempts: 'too_many_attempts',
    },
    /** A mailed one-time link (password reset, email verification, OAuth link). */
    token: {
        required: 'token_required',
        invalid: 'invalid_token',
        expired: 'expired_token',
        used: 'used_token',
    },
    credentials: {
        /** 400: the two new passwords differ. */
        passwordsMismatch: 'passwords_mismatch',
        /** 400: the password given to confirm an email link is wrong. */
        invalidPassword: 'invalid_password',
        /** 403: the email link of an account with a password needs that password. */
        passwordRequired: 'password_required',
        /** 400: the step-up proof needs the current password. */
        currentPasswordRequired: 'current_password_required',
        /** 400: the current password is wrong. */
        currentPasswordIncorrect: 'current_password_incorrect',
        /** 400: none of the step-up proofs asked for is available on this account. */
        proofUnavailable: 'proof_unavailable',
        /** 409: the account's address changed after the link was mailed. */
        emailChanged: 'email_changed',
        /** 403: the email link was opened in another session than the one that asked for it. */
        emailLinkWrongSession: 'email_link_wrong_session',
        /** 400: there is no address to confirm. */
        noPendingEmail: 'no_pending_email',
    },
    /** Every refusal of the MFA flows (re-exported as MFA_REASONS from shared/mfa). */
    mfa: {
        /** 403: the action needs a fresh proof; the body lists the proofs this account can give. */
        reauthRequired: 'reauth_required',
        /** 403: no proof this account can give is accepted here; sign in again. */
        signInAgainRequired: 'sign_in_again_required',
        /** 403: a staff role without the factor it needs. */
        mfaRequired: 'mfa_required',
        /** 403: a staff role whose session does not meet the requirement (level, age, recovery). */
        mfaSessionRequired: 'mfa_session_required',
        /** 401: the code or the assertion is wrong, or its step was used already. */
        invalidCode: 'invalid_code',
        /** 401: the second-step ticket is gone, foreign or out of attempts. */
        mfaTicketInvalid: 'mfa_ticket_invalid',
        /** 401: another request of this ticket finished the sign-in. */
        mfaTicketUsed: 'mfa_ticket_used',
        /** 401: the attempt took longer than its reservation; the same code may be sent again. */
        mfaAttemptExpired: 'mfa_attempt_expired',
        /** 503: the sign-in was confirmed but not finished yet; repeat the same request. */
        mfaCompletionPending: 'mfa_completion_pending',
        /** 403: a recovery session may not use this route. */
        recoverySession: 'recovery_session',
        /** 409: the account needs a verified email (or a phone with phone auth on) first. */
        recoveryContactRequired: 'recovery_contact_required',
        /** 409: a staff role keeps its last factor. */
        mfaRequiredForRole: 'mfa_required_for_role',
        /** 409: a staff role is given only to an account with a factor. */
        mfaNotEnrolled: 'mfa_not_enrolled',
        /** 409: the change would leave the account without any way to sign in. */
        lastSignInMethod: 'last_sign_in_method',
        /** 400: no setup (TOTP or passkey) of this id in this session (expired or replaced). */
        enrollmentNotFound: 'enrollment_not_found',
        /** 409: this passkey registration was finished with another key. */
        enrollmentUsed: 'enrollment_used',
        /** 409: the authenticator holds a key registered already. */
        passkeyExists: 'passkey_exists',
        /** 409: the account has the most passkeys it may have. */
        passkeyLimit: 'passkey_limit',
    },
    oauth: {
        /** 400: the sign-in method was removed from the account. */
        linkRevoked: 'oauth_link_revoked',
        /** 403: the account link was opened in another session than the one that asked for it. */
        linkWrongSession: 'oauth_link_wrong_session',
        /** 409: the provider account is linked to another user. */
        alreadyLinked: 'oauth_already_linked',
        /** 403: another site navigated the browser to the start of a sign-in. */
        crossSiteStart: 'oauth_cross_site_start',
    },
    account: {
        /** 400: the time zone is not an IANA zone this server knows. */
        unknownTimeZone: 'unknown_time_zone',
    },
    admin: {
        /** 400: the user id in the path or the filter is not a valid id. */
        invalidUserId: 'invalid_user_id',
        /** 409: the change would leave no administrator. */
        lastAdmin: 'last_admin',
        /** 409: a staff role is given only to an account with a verified identity. */
        identityUnverified: 'identity_unverified',
    },
    /** List queries. */
    query: {
        /** 400: the cursor is malformed, from another list or from an older format. */
        invalidCursor: 'invalid_cursor',
        /** 400: `from` is not before `to`. */
        invalidRange: 'invalid_range',
        /** 400: the `upTo` bound is not a valid notification id. */
        invalidUpTo: 'invalid_up_to',
    },
    /** Writes guarded by the `revision` of a row (optimistic locking, `pnpm gen:resource`). */
    record: {
        /**
         * 409: the row of the user exists, but its revision is not the one the request names:
         * it was changed after the client read it. A missing or foreign row is a 404 instead.
         */
        staleRevision: 'stale_revision',
    },
    notifications: {
        /** 400 for PUT /notifications/preferences: the channel is locked on for this kind. */
        channelLocked: 'channel_locked',
        /** 400 for PUT /notifications/preferences: the channel is not offered for this kind. */
        channelUnavailable: 'channel_unavailable',
    },
    push: {
        /** 400: the push service of the endpoint is not on the allow-list. */
        endpointNotAllowed: 'push_endpoint_not_allowed',
        /** 400: the endpoint URL is longer than the server stores. */
        endpointTooLong: 'push_endpoint_too_long',
        /** 409: the account has the most push subscriptions it may have. */
        subscriptionLimit: 'push_subscription_limit',
    },
    support: {
        /** 429: the user's support message budget is spent. */
        rateLimited: 'support_rate_limited',
        /** 429: the answer to the previous message is still being written. */
        busy: 'support_busy',
        /** 429: the AI usage budget of the support chat is spent. */
        budgetExceeded: 'support_budget_exceeded',
    },
} as const

type Catalog = typeof ErrorReason
type GroupValues<G> = G[keyof G]

export type ErrorReasonGroup = keyof Catalog
export type ErrorReason = { [K in ErrorReasonGroup]: GroupValues<Catalog[K]> }[ErrorReasonGroup]

/** Every catalog value, in catalog order. */
export const ErrorReasonValues: readonly ErrorReason[] = Object.values(ErrorReason).flatMap(
    (group) => Object.values(group) as ErrorReason[],
)

const KNOWN: ReadonlySet<string> = new Set(ErrorReasonValues)

export const isErrorReason = (value: unknown): value is ErrorReason =>
    typeof value === 'string' && KNOWN.has(value)

/** Why csrf_guard rejected an unsafe request: the `reason` of a 403 `csrf_invalid`. */
export const CsrfRejectReason = ErrorReason.csrf
export type CsrfRejectReason = GroupValues<Catalog['csrf']>

export const CURRENT_SESSION_REASON = ErrorReason.session.current
export const LOGOUT_RETRY_REASON = ErrorReason.session.logoutRetry
