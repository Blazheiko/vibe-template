import { hashPassword } from 'metautil'
import { ms, nowUnixMs, toIsoDateTime, type IsoDateTime } from 'shared/brand'
import appConfig from '#config/app.js'
import logger from '#logger'
import { smsAuthChallengeRepository } from '#app/shared/auth/sms-auth-challenge-repository.js'
import { passwordResetRepository } from '#app/shared/auth/password-reset-repository.js'
import { userRepository } from '#app/shared/user/user-repository.js'
import {
    addressMatches,
    claimEvent,
    claimLocked,
    destroySessionsQuietly,
    invalidatePendingPhoneChallenges,
} from './account-claim-service.js'
import { type } from '@arktype/type'
import { emailService } from '#app/shared/notifications/email-service.js'
import {
    defineTokenLinkEmailJob,
    issueTokenWithEmail,
} from '#app/shared/notifications/queued-email-service.js'
import { completeJobIn, defineAppQueueJob } from '#app/queue/define-queue-job.js'
import { enqueue } from '#app/queue/queue-service.js'
import { consumeAuthThrottle, resetAuthThrottle } from '#app/shared/auth/auth-throttle-service.js'
import { enforceThrottle } from '#app/shared/auth/enforce-throttle.js'
import {
    findSmsChallenge,
    confirmChallenge,
    deliverChallenge,
    findPendingChallenge,
    openSessionChallenge,
    SESSION_CHALLENGES_FULL,
    splitSessionChallenges,
    verifySmsCode,
} from './sms-challenge-service.js'
import { type ProofHolderAuditActor } from '#app/shared/audit/audit-actor.js'
import { auditService } from '#app/shared/audit/audit-service.js'
import { withTransactionResult } from '#app/shared/db/transaction-result.js'
import type { DbTransaction } from '#database/transaction.js'
import { findUsableToken, runTokenTransaction } from '#app/shared/auth/one-time-token.js'
import {
    mailAddresseeName,
    renderBrandedEmail,
    type RenderedEmail,
} from '#app/shared/notifications/email-templates.js'
import {
    isChallengeExpired,
    normalizeEmail,
    normalizePhone,
    RESET_PHONE_FLOW,
} from '#app/shared/auth/auth-normalize.js'
import { throttlePolicies } from '#config/throttle-policies.js'
import { authConfig } from '#config/auth.js'
import { extractChallengeUserId } from './sms-auth-challenge-metadata.js'
import { otpHashKey } from '#app/shared/auth/otp-verification-hash.js'
import {
    newSessionToken,
    rawTokenOf,
    unguessableOtpHash,
    type OtpHash,
} from '#app/shared/domain/secrets.js'
import { Result } from 'better-result'
import {
    appErrorMessage,
    type AppResult,
    badRequest,
    conflict,
    internalMessage,
    notFound,
    rateLimited,
} from '#app/shared/errors/errors.js'
import { maskEmailForLogs, maskPhoneForLogs } from '#vendor/utils/helpers/mask-sensitive.js'
import { userNotificationService } from '#app/features/notifications/index.js'
import { announcePasswordReset } from './password-reset-notice-service.js'
import { PRODUCT } from 'shared/product'
import type { UserId } from '#app/shared/domain/ids.js'

const PASSWORD_RESET_TTL_MS = ms(60 * 60 * 1000)
export const GENERIC_RESET_MESSAGE =
    'If an account with that email exists, a reset link will be sent shortly.'
/** Live reset challenges one number may have at once, one per browser session. */
const MAX_LIVE_RESET_CHALLENGES = 2

export const GENERIC_PHONE_RESET_MESSAGE =
    'If the phone number can be used for password reset, verification instructions will be sent shortly.'
function buildResetUrl(token: string): string {
    return `${appConfig.frontendUrl}/reset-password?token=${encodeURIComponent(token)}`
}

function createBlindVerificationCodeHash(): OtpHash {
    return unguessableOtpHash(otpHashKey())
}

function buildResetEmailContent(name: string, resetUrl: string): RenderedEmail {
    return renderBrandedEmail({
        subject: 'Reset your password',
        preheader: `Reset your ${PRODUCT.name} password.`,
        eyebrow: 'Password reset',
        title: 'Choose a new password',
        name,
        intro: `We received a request to reset your ${PRODUCT.name} password. Use the button below to set a new one.`,
        action: { kind: 'button', label: 'Reset password', url: resetUrl },
        footer: 'This link will expire in 1 hour. If you did not request a password reset, you can safely ignore this email.',
        textLines: [
            'We received a request to reset your password.',
            'Open this link to choose a new password:',
            resetUrl,
            '',
            'This link will expire in 1 hour.',
            'If you did not request a password reset, you can safely ignore this email.',
        ],
    })
}

/** The reset mail: sent while its token is pending (`skipped_stale` otherwise). */
export const passwordResetEmailJob = defineTokenLinkEmailJob({
    name: 'email.password-reset',
    repository: passwordResetRepository,
    data: type({ name: 'string' }),
    render: (rawToken, data) => buildResetEmailContent(data.name, buildResetUrl(rawToken)),
})

/**
 * Issues a reset token for the user and enqueues its mail, in one transaction under the user's
 * lock; `inTransaction` joins the same transaction (the request job's `done`). An account without
 * an address gets no token (`no_email`).
 */
async function issuePasswordReset(
    userId: UserId,
    inTransaction?: (tx: DbTransaction) => Promise<AppResult<void>>,
): Promise<AppResult<{ kind: 'issued' } | { kind: 'no_email' }>> {
    const issued = await issueTokenWithEmail(passwordResetRepository, passwordResetEmailJob, {
        userId,
        ttlMs: PASSWORD_RESET_TTL_MS,
        // The reset proves this address; it claims the account only while the
        // account still has it.
        extra: (user) => ({ targetEmail: user.email }),
        skip: (user) => (user.email === null ? { kind: 'no_email' as const } : undefined),
        // The name only of an account whose address was confirmed.
        mail: (user) => ({ to: user.email ?? '', data: { name: mailAddresseeName(user) } }),
        ...(inTransaction === undefined ? {} : { inTransaction }),
    })
    if (Result.isError(issued)) return Result.err(issued.error)
    return Result.ok({ kind: issued.value.kind === 'no_email' ? 'no_email' : 'issued' })
}

/**
 * A public "forgot password" request, enqueued by the request for any address. The worker finds
 * the account; none, or one without an address → `done` with `no_account` and no mail. Otherwise
 * the token, its mail job and the `done` of this job commit in ONE transaction, checked against
 * the claim token: a crash after the commit leaves the job done (no second token), an attempt
 * taken over before it leaves nothing. One open request per address (HMAC dedupe key).
 */
export const passwordResetRequestJob = defineAppQueueJob({
    name: 'auth.password-reset-request',
    payload: type({ email: 'string' }),
    sensitive: true,
    dedupeHmac: true,
    timeout: '1m',
    async handle({ email }, ctx) {
        if (!emailService.isConfigured()) {
            return { outcome: 'fail', retry: false, code: 'mail_not_configured' }
        }
        const user = await userRepository.findByEmail(normalizeEmail(email))
        if (user === undefined) return { outcome: 'done', note: 'no_account' }
        const issued = await issuePasswordReset(user.id, (tx) => completeJobIn(ctx, tx))
        if (Result.isError(issued)) {
            // Deleted between the lookup and the lock: nobody to mail.
            if (issued.error._tag === 'NotFound') return { outcome: 'done', note: 'no_account' }
            // claim_lost (the engine sees it and discards the attempt) or another refusal.
            throw new Error(appErrorMessage(issued.error))
        }
        if (issued.value.kind === 'no_email') return { outcome: 'done', note: 'no_account' }
        return undefined
    },
})

export const passwordResetService = {
    async requestPasswordReset(
        email: string,
        requestMeta: { ipAddress: string },
    ): Promise<AppResult<{ message: string }>> {
        const normalizedEmail = normalizeEmail(email)

        // The same generic answer for every outcome below: the response never tells whether
        // the address exists or whether the budget is spent. Every failure is caught on purpose
        // (ADR 0004, point 4): an error status would tell an address that gets this far apart
        // from one that does not.
        try {
            const byIp = await consumeAuthThrottle(
                throttlePolicies.forgotPasswordIp,
                requestMeta.ipAddress,
            )
            const allowed =
                byIp.allowed &&
                (normalizedEmail === '' ||
                    (
                        await consumeAuthThrottle(
                            throttlePolicies.forgotPasswordEmail,
                            normalizedEmail,
                        )
                    ).allowed)
            if (!allowed) return Result.ok({ message: GENERIC_RESET_MESSAGE })
        } catch (err: unknown) {
            logger.warn({ err }, 'Forgot password throttle unavailable')
            return Result.ok({ message: GENERIC_RESET_MESSAGE })
        }
        // A decision by the configuration, never by the account: with the mail off nothing is
        // enqueued for any address.
        if (normalizedEmail === '' || !emailService.isConfigured()) {
            return Result.ok({ message: GENERIC_RESET_MESSAGE })
        }

        // The request neither looks the account up nor locks anything: an existing and a missing
        // address take the same path, one insert into `jobs` (OWASP Forgot Password). The worker
        // finds the account and issues the token (passwordResetRequestJob).
        try {
            await enqueue(
                passwordResetRequestJob,
                { email: normalizedEmail },
                { dedupeKey: normalizedEmail },
            )
        } catch (err: unknown) {
            logger.warn(
                { err, emailMasked: maskEmailForLogs(normalizedEmail) },
                'Password reset request not enqueued',
            )
        }

        return Result.ok({ message: GENERIC_RESET_MESSAGE })
    },

    /**
     * Issues a reset token for a known user and enqueues its mail (the request job does this in
     * the worker). With the mail off: the configuration error, nothing issued.
     */
    async sendPasswordResetEmail(userId: UserId): Promise<AppResult<{ message: string }>> {
        const issued = await issuePasswordReset(userId)
        if (Result.isError(issued)) return Result.err(issued.error)
        return Result.ok({
            message:
                issued.value.kind === 'issued'
                    ? 'Password reset email will be sent shortly'
                    : GENERIC_RESET_MESSAGE,
        })
    },

    async startPhonePasswordReset(
        phone: string,
        defaultCountry: string | undefined,
        requestMeta: { ipAddress: string; sessionId: string | null },
    ): Promise<
        AppResult<{
            message: string
            challengeId?: string
            expiresAt?: IsoDateTime
            resendAvailableAt?: IsoDateTime
        }>
    > {
        if (!authConfig.phoneSms) {
            return Result.err(badRequest('Phone authentication is disabled'))
        }

        const normalizedPhoneResult = normalizePhone(phone, defaultCountry)
        if (Result.isError(normalizedPhoneResult)) {
            return Result.err(normalizedPhoneResult.error)
        }

        const normalizedPhone = normalizedPhoneResult.value

        const ipThrottle = await enforceThrottle(
            throttlePolicies.resetPhoneIp,
            requestMeta.ipAddress,
            rateLimited('Too many verification attempts. Please try again later.'),
        )
        if (Result.isError(ipThrottle)) {
            return Result.err(ipThrottle.error)
        }

        // The resend cooldown first: a start refused because a code was sent a moment
        // ago sends nothing, so it does not spend the hourly SMS budget of the number either.
        // The answer is the same for a known and an unknown number: both have a challenge.
        const pendingChallengeResult = await findPendingChallenge(normalizedPhone, RESET_PHONE_FLOW)
        if (Result.isError(pendingChallengeResult)) {
            return Result.err(pendingChallengeResult.error)
        }

        // A live challenge belongs to the session that started it, and only
        // that session replaces it. Another session used to get the generic answer
        // with no challenge at all, so whoever started first held the only one: the owner got
        // the codes by SMS and no `challengeId` to use them with. Now another session opens a
        // challenge of its own next to it, up to MAX_LIVE_RESET_CHALLENGES per number; nobody
        // can cancel a reset they did not start. One more session than that gets the generic
        // answer here, before anything is sent or spent.
        const { others } = splitSessionChallenges(
            await smsAuthChallengeRepository.findPendingForPhoneFlow(
                normalizedPhone,
                RESET_PHONE_FLOW,
            ),
            requestMeta.sessionId,
            nowUnixMs(),
        )
        if (others.length + 1 > MAX_LIVE_RESET_CHALLENGES) {
            return Result.ok({ message: GENERIC_PHONE_RESET_MESSAGE })
        }

        // Caught on purpose, like the e-mail flow: the answer stays the generic one.
        const lookup = await userRepository.findByPhone(normalizedPhone).then(
            (found) => ({ ok: true as const, user: found }),
            (err: unknown) => ({ ok: false as const, err }),
        )
        if (!lookup.ok) {
            logger.warn(
                { err: lookup.err, phoneMasked: maskPhoneForLogs(normalizedPhone) },
                'Failed to load user by phone for password reset',
            )
            return Result.ok({ message: GENERIC_PHONE_RESET_MESSAGE })
        }

        const user = lookup.user
        const shouldSendSms = user?.email === null

        // After the cooldown the session that started the reset gets a new code:
        // its waiting challenge is retired and a new one opened.
        const metadata = {
            ...(shouldSendSms ? { userId: String(user.id) } : { blind: true }),
            ipAddress: requestMeta.ipAddress,
            provider: authConfig.smsProvider,
            ...(requestMeta.sessionId !== null ? { sessionId: requestMeta.sessionId } : {}),
        }

        // The challenge is stored the same way for a number that gets an SMS and for one that
        // does not (unknown, or an account with an e-mail): the latter with a code hash nobody
        // can match, so the answer looks the same.
        const opened = await openSessionChallenge({
            phone: normalizedPhone,
            flow: RESET_PHONE_FLOW,
            ...(shouldSendSms ? {} : { codeHash: createBlindVerificationCodeHash() }),
            metadata,
            sessionId: requestMeta.sessionId,
            maxLive: MAX_LIVE_RESET_CHALLENGES,
            // The hourly SMS budget of the number, spent under the lock by the start
            // that opens a challenge. Spent before the lock, every start of a parallel burst
            // paid, though the cooldown checked under the lock refused all but one.
            spendBudget: () =>
                enforceThrottle(
                    throttlePolicies.smsSendPhone,
                    normalizedPhone,
                    rateLimited('Too many verification attempts. Please try again later.'),
                ),
        })
        if (Result.isError(opened)) return Result.err(opened.error)
        // Lost a race for the last place to another session's start.
        if (opened.value === SESSION_CHALLENGES_FULL) {
            return Result.ok({ message: GENERIC_PHONE_RESET_MESSAGE })
        }
        const created = opened.value

        // The code is sent after the answer, as the reset mail is. Waiting
        // for the SMS provider here made a number that gets an SMS answer later than one that
        // does not, which told which numbers are phone-only accounts. A failed send leaves
        // no live challenge (deliverChallenge invalidates it) and is logged.
        if (shouldSendSms) {
            void deliverChallenge(created, {
                phone: normalizedPhone,
                flow: RESET_PHONE_FLOW,
                metadata,
                noLongerValid: 'Phone reset challenge is no longer valid',
            }).then(
                (delivered) => {
                    if (Result.isError(delivered)) {
                        logger.warn(
                            { phoneMasked: maskPhoneForLogs(normalizedPhone) },
                            'Phone reset code was not recorded: the challenge is no longer valid',
                        )
                    }
                },
                (err: unknown) => {
                    logger.error(
                        { err, phoneMasked: maskPhoneForLogs(normalizedPhone) },
                        'Phone reset code was not sent',
                    )
                },
            )
        }

        return Result.ok({
            message: GENERIC_PHONE_RESET_MESSAGE,
            challengeId: created.id,
            expiresAt: toIsoDateTime(created.expiresAt),
            resendAvailableAt: toIsoDateTime(created.resendAvailableAt),
        })
    },

    async resetPassword(
        token: string,
        password: string,
        passwordConfirm: string,
        requestMeta: { ipAddress: string },
        /** The holder of the mailed link, in its request. */
        actor: ProofHolderAuditActor,
    ): Promise<AppResult<{ status: 'success'; signInMethods: string[] }>> {
        const throttle = await enforceThrottle(
            throttlePolicies.resetPasswordIp,
            requestMeta.ipAddress,
            rateLimited('Too many password reset attempts. Please try again later.'),
        )
        if (Result.isError(throttle)) {
            return Result.err(throttle.error)
        }

        const normalizedToken = token.trim()
        if (normalizedToken === '') {
            return Result.err(badRequest('Password reset token is required', 'token_required'))
        }

        if (password !== passwordConfirm) {
            return Result.err(badRequest('Passwords do not match', 'passwords_mismatch'))
        }

        const found = await findUsableToken(passwordResetRepository, rawTokenOf(normalizedToken), {
            used: badRequest('Password reset link has already been used', 'used_token'),
            expired: badRequest('Password reset link has expired', 'expired_token'),
        })
        if (Result.isError(found)) {
            return Result.err(found.error)
        }

        const resetToken = found.value
        if (resetToken === undefined) {
            return Result.err(badRequest('Password reset link is invalid', 'invalid_token'))
        }

        const newPasswordHash = await hashPassword(password)

        // Lock the user, check the address, consume the token and set the
        // password with the rotated sessionToken (ADR 0002) in ONE transaction. On an
        // account whose address was never verified the reset is a claim: the mailbox owner
        // gets the account and everything set up before the address was proven goes away.
        // Of two concurrent requests with one link exactly one consumes it; a failure rolls
        // everything back, the link stays usable and the password stays as it was.
        const applied = await runTokenTransaction(passwordResetRepository, resetToken, {
            check: (user) =>
                resetToken.targetEmail !== null && addressMatches(user, resetToken.targetEmail)
                    ? Result.ok(undefined)
                    : Result.err(
                          conflict(
                              'The account email changed after this link was sent',
                              'email_changed',
                          ),
                      ),
            apply: async (user, tx) => {
                const outcome = await claimLocked(tx, user, { newPasswordHash })
                // A claim retired them already; a verified account's phone stays, its
                // pending challenges go, in the same commit.
                if (!outcome.claimed && user.phone !== null && user.phone !== '') {
                    await invalidatePendingPhoneChallenges(user.phone, tx)
                }
                // The reset and, for an unverified account, the claim, as one change of
                // the locked row: one stamp, committed with it.
                const stamp = await auditService.stamp(tx)
                const events = await auditService.record(tx, stamp, actor, [
                    {
                        action: 'auth.password.reset',
                        targetId: String(user.id),
                        targetUserId: user.id,
                        input: { claimed: outcome.claimed },
                    },
                    ...claimEvent(outcome),
                ])
                return {
                    userId: user.id,
                    previousSessionToken: outcome.previousSessionToken,
                    claimed: outcome.claimed,
                    email: outcome.user.email,
                    name: outcome.user.name,
                    events,
                }
            },
            invalidate: [passwordResetRepository],
        })
        if (applied.kind === 'user_missing') {
            return Result.err(notFound('User', 'User not found'))
        }
        if (applied.kind === 'rejected') {
            return Result.err(applied.error)
        }
        if (applied.kind === 'unusable') {
            return Result.err(
                applied.reason === 'expired'
                    ? badRequest('Password reset link has expired', 'expired_token')
                    : badRequest('Password reset link has already been used', 'used_token'),
            )
        }
        const user = applied.value
        auditService.logCommitted(actor.logger, user.events)

        // ADR 0002: the rotated sessionToken is the revocation. This only deletes records
        // that are already rejected, so a failure is logged and must not fail a reset that
        // has been committed.
        await destroySessionsQuietly(user.previousSessionToken, user.userId)

        userNotificationService.security(
            user.userId,
            user.claimed ? 'account_claimed' : 'password_reset',
        )
        // The reset leaves the linked sign-in methods in place; say which.
        const signInMethods = await announcePasswordReset(user)
        return Result.ok({ status: 'success', signInMethods })
    },

    async completePhonePasswordReset(
        challengeId: string,
        code: string,
        password: string,
        passwordConfirm: string,
        requestMeta: { ipAddress: string },
        /** The holder of the SMS code, in its request. */
        actor: ProofHolderAuditActor,
    ): Promise<AppResult<{ status: 'success'; signInMethods: string[] }>> {
        if (!authConfig.phoneSms) {
            return Result.err(badRequest('Phone authentication is disabled'))
        }

        if (password !== passwordConfirm) {
            return Result.err(badRequest('Passwords do not match', 'passwords_mismatch'))
        }

        const ipThrottle = await enforceThrottle(
            throttlePolicies.confirmResetPhoneIp,
            requestMeta.ipAddress,
            rateLimited('Too many verification attempts. Please try again later.'),
        )
        if (Result.isError(ipThrottle)) {
            return Result.err(ipThrottle.error)
        }

        // Intentional: phone reset completion is not bound to the current browser session.
        // Users may request the SMS on one device and complete the reset from another.
        const challenge = await findSmsChallenge(challengeId)
        if (challenge?.flow !== RESET_PHONE_FLOW) {
            return Result.err(badRequest('Phone reset challenge is invalid'))
        }

        if (
            challenge.invalidatedAt !== null ||
            challenge.confirmedAt !== null ||
            isChallengeExpired(challenge.expiresAt)
        ) {
            return Result.err(badRequest('Phone reset challenge is no longer valid'))
        }

        // Every code tried against this number spends a daily budget that a
        // new challenge does not renew. Spent before the comparison, like every other budget.
        const attempts = await enforceThrottle(
            throttlePolicies.resetPhoneCodeAttemptsPhone,
            challenge.phone,
            rateLimited('Too many verification attempts. Please try again later.'),
        )
        if (Result.isError(attempts)) {
            return Result.err(attempts.error)
        }

        const codeResult = await verifySmsCode(challenge, code, {
            noLongerValid: 'Phone reset challenge is no longer valid',
        })
        if (Result.isError(codeResult)) {
            return Result.err(codeResult.error)
        }

        const challengeUserId = extractChallengeUserId(challenge.metadata)
        if (challengeUserId === null) {
            return Result.err(badRequest('Invalid verification code'))
        }

        // Hashed before the lock: the row stays locked only for the statements below.
        const newPasswordHash = await hashPassword(password)

        // The user is locked first and the account re-checked on the locked
        // row; the challenge is confirmed, the phone challenges and reset links retired and the
        // password rotated in one transaction. A refusal or a failure on the way rolls all of it
        // back, the confirmation included, so the code can be used again within its budget. The
        // try spent by verifySmsCode above stays spent.
        const reset = await withTransactionResult(async (tx) => {
            const user = await userRepository.lockById(challengeUserId, tx)
            if (user?.email !== null || user.phone !== challenge.phone) {
                return Result.err(badRequest('Phone reset challenge is invalid'))
            }

            const confirmedResult = await confirmChallenge(
                challenge,
                { noLongerValid: 'Phone reset challenge is no longer valid' },
                tx,
            )
            if (Result.isError(confirmedResult)) {
                return Result.err(confirmedResult.error)
            }

            await invalidatePendingPhoneChallenges(challenge.phone, tx)
            await passwordResetRepository.invalidatePendingByUserId(user.id, tx)

            const updated = await userRepository.update(
                user.id,
                { password: newPasswordHash, sessionToken: newSessionToken() },
                tx,
            )
            if (updated === undefined) {
                return Result.err(internalMessage('Failed to update password'))
            }

            // Committed with the reset; a failed insert leaves the code unconfirmed.
            const stamp = await auditService.stamp(tx)
            const events = await auditService.record(tx, stamp, actor, [
                {
                    action: 'auth.password.reset',
                    targetId: String(user.id),
                    targetUserId: user.id,
                    input: { claimed: false },
                },
            ])

            return Result.ok({
                updatedUser: updated,
                previousSessionToken: user.sessionToken,
                events,
            })
        })
        if (Result.isError(reset)) {
            return Result.err(reset.error)
        }
        const { updatedUser, previousSessionToken, events } = reset.value
        auditService.logCommitted(actor.logger, events)

        // ADR 0002: best-effort memory cleanup, see the email reset above.
        await destroySessionsQuietly(previousSessionToken, updatedUser.id)

        // The owner proved the number; the day's budget of code attempts starts anew.
        try {
            await resetAuthThrottle(throttlePolicies.resetPhoneCodeAttemptsPhone, challenge.phone)
        } catch (err: unknown) {
            logger.warn({ err }, 'Phone reset code attempts budget was not cleared')
        }

        userNotificationService.security(updatedUser.id, 'password_reset')
        // A phone-only account has no address to mail; the page still shows the list.
        const signInMethods = await announcePasswordReset({
            userId: updatedUser.id,
            email: updatedUser.email,
            name: updatedUser.name,
        })
        return Result.ok({ status: 'success', signInMethods })
    },
}
