import { ErrorReason } from 'shared/errors'
import appConfig from '#config/app.js'
import { ms } from 'shared/brand'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import { rawTokenOf, type SessionToken } from '#app/shared/domain/secrets.js'
import logger from '#logger'
import { emailLinkVerificationRepository } from '#app/shared/auth/email-link-verification-repository.js'
import { emailVerificationRepository } from '#app/shared/auth/email-verification-repository.js'
import { userRepository } from '#app/shared/user/user-repository.js'
import {
    userActorOf,
    withProof,
    withRole,
    type AuditRequest,
} from '#app/shared/audit/audit-actor.js'
import { auditService, type RecordedAuditEvent } from '#app/shared/audit/audit-service.js'
import { type } from '@arktype/type'
import {
    defineTokenLinkEmailJob,
    issueTokenWithEmail,
} from '#app/shared/notifications/queued-email-service.js'
import { PRODUCT } from 'shared/product'
import { Result } from 'better-result'
import { validatePassword } from 'metautil'
import {
    type AppError,
    appErrorMessage,
    type AppResult,
    badRequest,
    conflict,
    forbidden,
    notFound,
    rateLimited,
    sessionRevoked,
} from '#app/shared/errors/errors.js'
import { isUniqueViolation } from '#database/db-errors.js'
import { enforceThrottle } from '#app/shared/auth/enforce-throttle.js'
import { normalizeEmail } from '#app/shared/auth/auth-normalize.js'
import {
    findUsableToken,
    runTokenTransaction,
    type TokenTransactionOutcome,
} from '#app/shared/auth/one-time-token.js'
import {
    renderBrandedEmail,
    type RenderedEmail,
} from '#app/shared/notifications/email-templates.js'
import { throttlePolicies } from '#config/throttle-policies.js'
import { safeEqual } from '#vendor/utils/helpers/safe-equal.js'
import type { UserId } from '#app/shared/domain/ids.js'

const EMAIL_VERIFICATION_TTL_MS = ms(24 * 60 * 60 * 1000)
function buildVerificationUrl(token: string): string {
    const baseUrl = appConfig.frontendUrl
    return `${baseUrl}/verify-email?token=${encodeURIComponent(token)}`
}

// The address is not confirmed yet, so the mail greets nobody by name: the
// name of the account was chosen by whoever asked for this mail, and that need not be the
// owner of the mailbox.
function buildLinkEmailContent(verificationUrl: string): RenderedEmail {
    return renderBrandedEmail({
        subject: 'Confirm your new email',
        eyebrow: 'Email linking',
        title: 'Confirm your new email address',
        name: '',
        intro: `Confirm this email to finish linking it to your ${PRODUCT.name} account. Open the link in the browser where you are signed in to that account.`,
        action: { kind: 'link', url: verificationUrl },
        footer: 'This link will expire in 24 hours. If you did not request this, ignore this email: the link does nothing unless you are signed in to the account that asked for it.',
        textLines: [
            `Please confirm this new email address for your ${PRODUCT.name} account by opening this link`,
            'in the browser where you are signed in to that account:',
            verificationUrl,
            '',
            'This link will expire in 24 hours.',
            'If you did not request this, ignore this email.',
        ],
    })
}

function buildEmailContent(verificationUrl: string): RenderedEmail {
    return renderBrandedEmail({
        subject: 'Confirm your email',
        preheader: `Confirm your ${PRODUCT.name} email address.`,
        eyebrow: 'Email verification',
        title: 'Confirm your email address',
        name: '',
        intro: `Finish setting up your ${PRODUCT.name} account by confirming this email address. You will be asked for the password you chose when you signed up.`,
        action: { kind: 'button', label: 'Confirm email', url: verificationUrl },
        footer: 'This link will expire in 24 hours. If you did not create an account, ignore this email: without the account password the link confirms nothing.',
        textLines: [
            'Please confirm your email address by opening this link',
            'and entering the password you chose when you signed up:',
            verificationUrl,
            '',
            'This link will expire in 24 hours.',
            'If you did not create an account, ignore this email.',
        ],
    })
}

export const EMAIL_LINK_WRONG_SESSION = ErrorReason.credentials.emailLinkWrongSession
export const VERIFY_PASSWORD_REQUIRED = ErrorReason.credentials.passwordRequired
export const VERIFY_PASSWORD_INVALID = ErrorReason.credentials.invalidPassword

/** The registration link's owner check by password. */
async function checkOwnerPassword(
    owner: { id: UserId; password: string | null },
    password: string | undefined,
): Promise<AppResult<void>> {
    if (password === undefined || password === '') {
        return Result.err(
            forbidden(
                'Enter the password of this account to confirm the email',
                VERIFY_PASSWORD_REQUIRED,
            ),
        )
    }
    const throttle = await enforceThrottle(
        throttlePolicies.verifyEmailPasswordUser,
        String(owner.id),
        rateLimited('Too many verification attempts. Please try again later.'),
    )
    if (Result.isError(throttle)) return Result.err(throttle.error)

    const stored = owner.password
    const valid = stored !== null && stored !== '' && (await validatePassword(password, stored))
    return valid
        ? Result.ok(undefined)
        : Result.err(badRequest('Password is incorrect', VERIFY_PASSWORD_INVALID))
}

/** The answer for a token transaction that did not apply, or undefined when it did. */
function tokenOutcomeError(
    outcome: TokenTransactionOutcome<unknown>,
    used: AppError,
    expired: AppError,
): AppError | undefined {
    switch (outcome.kind) {
        case 'applied':
            return undefined
        case 'unusable':
            return outcome.reason === 'expired' ? expired : used
        case 'rejected':
            return outcome.error
        case 'user_missing':
            return notFound('User', 'User not found')
    }
}

/** The registration mail (after registering, the resend button, a sign-in of an unverified account). */
export const verifyRegistrationEmailJob = defineTokenLinkEmailJob({
    name: 'email.verify-registration',
    repository: emailVerificationRepository,
    data: type({}),
    render: (rawToken) => buildEmailContent(buildVerificationUrl(rawToken)),
})

/** The mail that confirms an address linked to an account without one. */
export const verifyLinkEmailJob = defineTokenLinkEmailJob({
    name: 'email.verify-link',
    repository: emailLinkVerificationRepository,
    data: type({}),
    render: (rawToken) => buildLinkEmailContent(buildVerificationUrl(rawToken)),
})

export const emailVerificationService = {
    /**
     * Issues the registration token and enqueues its mail in one transaction. Mail not
     * configured: the configuration error, nothing locked or issued.
     */
    async sendVerificationEmail(userId: UserId): Promise<AppResult<{ message: string }>> {
        const issued = await issueTokenWithEmail(
            emailVerificationRepository,
            verifyRegistrationEmailJob,
            {
                userId,
                ttlMs: EMAIL_VERIFICATION_TTL_MS,
                // Checked on the locked row: a verification or a change of address that
                // committed meanwhile is seen here, not after a token was issued for it.
                skip: (user) =>
                    user.emailVerifiedAt !== null
                        ? { kind: 'already_verified' as const }
                        : undefined,
                check: (user) =>
                    user.email === null
                        ? Result.err(badRequest('Email verification requires an email address'))
                        : Result.ok(undefined),
                mail: (user) => ({ to: user.email ?? '', data: {} }),
            },
        )
        if (Result.isError(issued)) return Result.err(issued.error)
        if (issued.value.kind === 'already_verified') {
            return Result.ok({ message: 'Email is already verified' })
        }

        return Result.ok({ message: 'Verification email will be sent shortly' })
    },

    /**
     * `requester` is who opens the link. A registration link confirms the account
     * only from a session of that account or with its password, and an email link only from
     * a session of the account that asked for it: a link mailed to somebody who did not ask
     * for it does nothing when clicked.
     */
    async verifyEmail(
        token: string,
        requestMeta: { ipAddress: string },
        requester: {
            userId: UserId | null
            presentedSessionToken: SessionToken | undefined
            password?: string
        },
        /** The request, for the audit event of an e-mail link. */
        request: AuditRequest,
    ): Promise<AppResult<{ message: string }>> {
        const throttle = await enforceThrottle(
            throttlePolicies.verifyEmailIp,
            requestMeta.ipAddress,
            rateLimited('Too many verification attempts. Please try again later.'),
        )
        if (Result.isError(throttle)) {
            return Result.err(throttle.error)
        }

        const normalizedToken = token.trim()
        if (normalizedToken === '') {
            return Result.err(badRequest('Verification token is required'))
        }

        const usedMessage = badRequest('Verification link has already been used')
        const expiredMessage = badRequest('Verification link has expired')

        const verificationResult = await findUsableToken(
            emailVerificationRepository,
            rawTokenOf(normalizedToken),
            {
                used: usedMessage,
                expired: expiredMessage,
            },
        )
        if (Result.isError(verificationResult)) {
            return Result.err(verificationResult.error)
        }

        const verification = verificationResult.value
        if (verification === undefined) {
            const linkVerificationResult = await findUsableToken(
                emailLinkVerificationRepository,
                rawTokenOf(normalizedToken),
                {
                    used: usedMessage,
                    expired: expiredMessage,
                },
            )
            if (Result.isError(linkVerificationResult)) {
                return Result.err(linkVerificationResult.error)
            }

            const linkVerification = linkVerificationResult.value
            if (linkVerification === undefined) {
                return Result.err(badRequest('Verification link is invalid'))
            }

            if (requester.userId !== linkVerification.userId) {
                return Result.err(
                    forbidden(
                        'Open this link while signed in to the account that asked for it',
                        EMAIL_LINK_WRONG_SESSION,
                    ),
                )
            }

            const targetEmail = normalizeEmail(linkVerification.targetEmail)
            const conflictingUser = await userRepository.findByEmail(targetEmail)
            if (conflictingUser !== undefined && conflictingUser.id !== linkVerification.userId) {
                return Result.err(conflict('Email is already linked to another account'))
            }

            // Lock the user, check the row, consume the token and link the
            // address in ONE transaction; a failure rolls all of it back (the link stays
            // usable).
            let linked: TokenTransactionOutcome<RecordedAuditEvent[]>
            try {
                linked = await runTokenTransaction(
                    emailLinkVerificationRepository,
                    linkVerification,
                    {
                        // The link adds an address to an account that has none; one linked
                        // meanwhile (another link, a change) is not overwritten.
                        check: (user) => {
                            // The session that opened the link must still be current.
                            const presented = requester.presentedSessionToken
                            if (
                                presented === undefined ||
                                !safeEqual(user.sessionToken, presented)
                            ) {
                                return Result.err(sessionRevoked())
                            }
                            return user.email === null || user.email === ''
                                ? Result.ok(undefined)
                                : Result.err(conflict('Email is already linked to this account'))
                        },
                        apply: async (user, tx) => {
                            const updated = await userRepository.update(
                                user.id,
                                { email: targetEmail, emailVerifiedAt: new Date() },
                                tx,
                            )
                            if (updated === undefined)
                                throw new Error('User disappeared during linking')
                            // The owner of the session that opened the link, with the
                            // link as its proof; committed with the address.
                            const actor = withProof(
                                withRole(userActorOf(user.id, request), user.role),
                                'email_link',
                            )
                            const stamp = await auditService.stamp(tx)
                            return auditService.record(tx, stamp, actor, [
                                {
                                    action: 'auth.email.linked',
                                    targetId: String(user.id),
                                    targetUserId: user.id,
                                    input: {},
                                },
                            ])
                        },
                        invalidate: [emailLinkVerificationRepository],
                    },
                )
            } catch (err: unknown) {
                // Another account took the address between the check above and the update:
                // the unique index answers, and that is a business outcome, not a failure.
                if (isUniqueViolation(err)) {
                    return Result.err(conflict('Email is already linked to another account'))
                }
                throw err
            }
            const linkError = tokenOutcomeError(linked, usedMessage, expiredMessage)
            if (linkError !== undefined) return Result.err(linkError)
            if (linked.kind === 'applied') {
                auditService.logCommitted(
                    userActorOf(linkVerification.userId, request).logger,
                    linked.value,
                )
            }

            return Result.ok({ message: 'Email linked successfully' })
        }

        // Who opens a registration link must be the account's owner: signed in to
        // it, or knowing its password. Checked before the transaction, so a wrong password
        // does not use the link up.
        const owner = await userRepository.findById(verification.userId)
        if (owner === undefined) {
            return Result.err(notFound('User', 'User not found'))
        }
        const ownSession =
            requester.userId === owner.id &&
            requester.presentedSessionToken !== undefined &&
            safeEqual(requester.presentedSessionToken, owner.sessionToken)
        if (!ownSession && owner.emailVerifiedAt === null) {
            const passwordResult = await checkOwnerPassword(owner, requester.password)
            if (Result.isError(passwordResult)) return Result.err(passwordResult.error)
        }

        // The verification is applied under the user lock, see the link branch.
        const verified = await runTokenTransaction(emailVerificationRepository, verification, {
            apply: async (user, tx) => {
                if (user.emailVerifiedAt === null) {
                    const updated = await userRepository.update(
                        user.id,
                        { emailVerifiedAt: new Date() },
                        tx,
                    )
                    if (updated === undefined)
                        throw new Error('User disappeared during verification')
                }
            },
            invalidate: [emailVerificationRepository],
        })
        const verifyError = tokenOutcomeError(verified, usedMessage, expiredMessage)
        if (verifyError !== undefined) return Result.err(verifyError)

        return Result.ok({ message: 'Email confirmed successfully' })
    },

    async queueVerificationEmail(
        userId: UserId,
        /**
         * Checked right before the mail is queued; a logout in another tab deletes this
         * session's record without rotating users.session_token.
         */
        sessionStored: () => Promise<boolean>,
    ): Promise<AppResult<{ message: string }>> {
        const throttle = await enforceThrottle(
            throttlePolicies.resendVerificationUser,
            String(userId),
            rateLimited('Too many verification emails requested. Please try again later.'),
        )
        if (Result.isError(throttle)) {
            return Result.err(throttle.error)
        }
        // And the daily budget, shared with the mail a sign-in sends.
        const daily = await enforceThrottle(
            throttlePolicies.verificationMailUserDaily,
            String(userId),
            rateLimited('Too many verification emails requested. Please try again later.'),
        )
        if (Result.isError(daily)) {
            return Result.err(daily.error)
        }

        const user = await userRepository.findById(userId)
        if (user === undefined) {
            return Result.err(notFound('User', 'User not found'))
        }

        if (user.emailVerifiedAt !== null) {
            return Result.ok({ message: 'Email is already verified' })
        }

        if (!(await sessionStored())) {
            return Result.err(sessionRevoked())
        }

        // Issued and enqueued before the answer; a failure is logged and the answer stays the
        // same (the user may ask again within the budget).
        await this.sendVerificationEmailInBackground(userId, 'manual resend')
        return Result.ok({ message: 'Verification email will be sent shortly' })
    },

    /**
     * `sendVerificationEmail` for a flow whose answer does not depend on the mail: a failure to
     * issue or enqueue is logged, never thrown. The mail itself is sent by the queue.
     */
    async sendVerificationEmailInBackground(
        userId: UserId,
        reason: 'registration' | 'manual resend' | 'unverified login',
    ): Promise<void> {
        try {
            const result = await this.sendVerificationEmail(userId)
            if (Result.isError(result)) {
                logger.warn(
                    {
                        userId: String(userId),
                        reason: appErrorMessage(result.error),
                        trigger: reason,
                    },
                    'Verification email not enqueued',
                )
            }
        } catch (err) {
            logger.error(
                { err, userId: String(userId), trigger: reason },
                'Unexpected error while enqueueing the verification email',
            )
        }
    },

    async sendVerificationEmailAfterRegistration(userId: UserId): Promise<void> {
        await this.sendVerificationEmailInBackground(userId, 'registration')
    },

    /**
     * `presentedSessionToken`: the token of the session that asked (`Auth.getPresentedUserToken`).
     * The link is issued only while it is still the user's current one.
     */
    async sendLinkVerificationEmail(
        userId: UserId,
        targetEmail: NormalizedEmail,
        presentedSessionToken: SessionToken | undefined,
    ): Promise<AppResult<{ message: string }>> {
        const issued = await issueTokenWithEmail(
            emailLinkVerificationRepository,
            verifyLinkEmailJob,
            {
                userId,
                ttlMs: EMAIL_VERIFICATION_TTL_MS,
                extra: { targetEmail },
                check: (user) => {
                    if (
                        presentedSessionToken === undefined ||
                        !safeEqual(user.sessionToken, presentedSessionToken)
                    ) {
                        return Result.err(sessionRevoked())
                    }
                    if (user.email !== null && user.email !== '') {
                        return Result.err(badRequest('Email is already linked to this account'))
                    }
                    return Result.ok(undefined)
                },
                // The mail goes to the new address, which the token remembers.
                mail: () => ({ to: targetEmail, data: {} }),
            },
        )
        if (Result.isError(issued)) {
            return Result.err(issued.error)
        }

        return Result.ok({
            message: 'Verification email will be sent shortly',
        })
    },
}
