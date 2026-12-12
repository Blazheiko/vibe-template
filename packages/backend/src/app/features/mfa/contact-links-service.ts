import { emailLinkVerificationRepository } from '#app/shared/auth/email-link-verification-repository.js'
import { smsAuthChallengeRepository } from '#app/shared/auth/sms-auth-challenge-repository.js'
import type { DbExecutor } from '#database/transaction.js'
import type { UserId } from '#app/shared/domain/ids.js'

// Linking a phone or an email is allowed
// by a fresh proof at its start and finished by the SMS code or the mailed link. A change of the
// account's MFA (a factor turned on, off or replaced, a reset) ends every such link still pending,
// in the transaction of that change, so a link allowed under the old protection cannot finish
// under the new one, as a password change retires the reset links.
export async function retirePendingContactLinks(userId: UserId, tx: DbExecutor): Promise<void> {
    await smsAuthChallengeRepository.invalidatePendingLinksOfUser(userId, tx)
    await emailLinkVerificationRepository.invalidatePendingByUserId(userId, tx)
}
