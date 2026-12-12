import type { ProofAccount } from 'shared/mfa'

import { authConfig } from '#config/auth.js'
import { recoveryCodeRepository } from '#app/shared/auth/recovery-code-repository.js'
import { totpFactorRepository } from '#app/shared/auth/totp-factor-repository.js'
import { webauthnCredentialRepository } from '#app/shared/auth/webauthn-credential-repository.js'
import type { TotpFactorRow } from '#app/shared/auth/totp-factor-repository.js'
import type { DbExecutor } from '#database/transaction.js'
import { type UserId } from '#app/shared/domain/ids.js'

// What the MFA flows need to know about an
// account, read from the database (inside the caller's transaction when it holds the row lock).

export interface MfaUserFields {
    id: UserId
    password: string | null
    email: string | null
    emailVerifiedAt: Date | null
    phone: string | null
}

export interface MfaAccount {
    userId: UserId
    hasPassword: boolean
    totp: TotpFactorRow | undefined
    /** The number of passkeys. */
    passkeys: number
    recoveryCodesRemaining: number
    /**
     * A verified channel through which the owner can set a password again: a verified email,
     * or a phone while phone auth (and so the phone reset) is on.
     */
    hasRecoveryContact: boolean
}

export const hasPasswordOf = (user: Pick<MfaUserFields, 'password'>): boolean =>
    user.password !== null && user.password !== ''

export const hasRecoveryContactOf = (
    user: Pick<MfaUserFields, 'email' | 'emailVerifiedAt' | 'phone'>,
): boolean =>
    (user.email !== null && user.emailVerifiedAt !== null) ||
    (authConfig.phoneSms && user.phone !== null && user.phone !== '')

export async function loadMfaAccount(
    user: MfaUserFields,
    executor?: DbExecutor,
): Promise<MfaAccount> {
    const [totp, passkeys, recoveryCodesRemaining] = await Promise.all([
        totpFactorRepository.findByUserId(user.id, executor),
        webauthnCredentialRepository.countByUserId(user.id, executor),
        recoveryCodeRepository.countUnused(user.id, executor),
    ])
    return {
        userId: user.id,
        hasPassword: hasPasswordOf(user),
        totp,
        passkeys,
        recoveryCodesRemaining,
        hasRecoveryContact: hasRecoveryContactOf(user),
    }
}

/** The second factors of a user, without the rest of the account (the sign-in gate). */
export async function loadMfaFactors(
    userId: UserId,
    executor?: DbExecutor,
): Promise<{ totp: TotpFactorRow | undefined; passkeys: number }> {
    const [totp, passkeys] = await Promise.all([
        totpFactorRepository.findByUserId(userId, executor),
        webauthnCredentialRepository.countByUserId(userId, executor),
    ])
    return { totp, passkeys }
}

export const proofAccountOf = (account: MfaAccount): ProofAccount => ({
    hasPassword: account.hasPassword,
    totp: account.totp !== undefined,
    passkeys: account.passkeys,
})

export const mfaEnabledOf = (account: MfaAccount): boolean =>
    account.totp !== undefined || account.passkeys > 0
