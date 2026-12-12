import { passwordResetRepository } from '#app/shared/auth/password-reset-repository.js'
import { smsAuthChallengeRepository } from '#app/shared/auth/sms-auth-challenge-repository.js'
import type { UserId } from '#app/shared/domain/ids.js'
import type { DbTransaction } from '#database/transaction.js'
import { LINK_PHONE_FLOW, RESET_PHONE_FLOW } from '#app/shared/auth/auth-normalize.js'

/**
 * Retires the pending SMS challenges of a phone (reset and link), in `executor`'s transaction
 * when given. Used by every flow that ends what was asked for the account before it: a claim, an
 * email reset, change-password and logout-all.
 */
export async function invalidatePendingPhoneChallenges(
    phone: string,
    executor?: DbTransaction,
): Promise<void> {
    // One after the other: inside a transaction both statements share one connection.
    await smsAuthChallengeRepository.invalidatePendingForPhoneFlow(
        phone,
        RESET_PHONE_FLOW,
        executor,
    )
    await smsAuthChallengeRepository.invalidatePendingForPhoneFlow(phone, LINK_PHONE_FLOW, executor)
}

/**
 * What every revocation of the other sessions retires in its own transaction: the
 * pending password-reset links and the SMS challenges of the phone.
 * Logout-all, change-password and "end all other sessions" call it; a reset asked for before
 * cannot finish after.
 */
export async function retirePendingResets(
    user: { id: UserId; phone: string | null },
    tx: DbTransaction,
): Promise<void> {
    await passwordResetRepository.invalidatePendingByUserId(user.id, tx)
    if (user.phone !== null && user.phone !== '') {
        await invalidatePendingPhoneChallenges(user.phone, tx)
    }
}
