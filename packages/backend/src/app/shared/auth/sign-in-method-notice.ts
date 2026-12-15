import { PRODUCT } from 'shared/product'

import appConfig from '#config/app.js'
import { enqueueEmailNotice } from '#app/shared/notifications/queued-email-service.js'
import {
    mailSafeDisplayName,
    renderBrandedEmail,
} from '#app/shared/notifications/email-templates.js'
import { asNotificationProvider } from '#app/shared/auth/notification-provider.js'
import { userNotificationService } from '#app/features/notifications/index.js'
import { providerTitle } from '#app/shared/auth/oauth-provider-titles.js'
import logger from '#vendor/utils/logger.js'
import type { UserId } from '#app/shared/domain/ids.js'

// Linking an identity of another provider to an
// account adds a way to sign in that outlives a password change, a password reset and "log out
// everywhere". It used to be announced as an ordinary "new sign-in", by push only, so the owner
// of an account whose mailbox somebody else could read for a moment had no way to notice it.
// The notice says what happened, by push and by mail to the account's address.

export interface SignInMethodAdded {
    userId: UserId
    /** The account's address; null for an account without one (nothing is mailed). */
    email: string | null
    name: string
    /** The provider's id, as stored with the identity: "github" (the notification names it). */
    provider: string
    /** The profile name the provider reported: outside data, quoted only when it is harmless. */
    providerName: string | null
}

export function renderSignInMethodAddedEmail(notice: {
    name: string
    /** The provider's name as shown to people: "GitHub". */
    providerTitle: string
    providerName: string | null
}): ReturnType<typeof renderBrandedEmail> {
    const { providerTitle } = notice
    const profile = notice.providerName === null ? null : mailSafeDisplayName(notice.providerName)
    const who =
        profile === null
            ? `A ${providerTitle} account`
            : `The ${providerTitle} account "${profile}"`
    const what = `${who} was linked to your ${PRODUCT.name} account. It can now be used to sign in.`
    const warning = `If it was not you, remove it on the account page right away: this sign-in method keeps working after a password change.`
    const url = `${appConfig.frontendUrl}/account`
    return renderBrandedEmail({
        subject: `A new sign-in method was added to your account`,
        eyebrow: 'Security notice',
        title: `${providerTitle} was linked to your account`,
        name: notice.name,
        intro: what,
        action: { kind: 'link', url },
        footer: warning,
        textLines: [what, '', warning, url],
    })
}

const enqueueMail = async (notice: SignInMethodAdded, to: string): Promise<void> => {
    const content = renderSignInMethodAddedEmail({
        name: notice.name,
        providerTitle: providerTitle(notice.provider),
        providerName: notice.providerName,
    })
    // No dedupe key: a link is committed once, so two notices are two links, and an account may
    // hold two identities of one provider (the unique index is provider + provider user id). A
    // second, foreign link must never be hidden behind the first one's notice.
    await enqueueEmailNotice(
        { to, subject: content.subject, text: content.text, html: content.html },
        { userId: notice.userId },
    )
}

/**
 * The push and the mail (enqueued before the promise settles) of a committed link. Never
 * rejects: a failure is logged, the sign-in that follows goes on.
 */
export async function notifySignInMethodAdded(notice: SignInMethodAdded): Promise<void> {
    const provider = asNotificationProvider(notice.provider)
    if (provider !== null) {
        userNotificationService.security(notice.userId, 'sign_in_method_added', { provider })
    }
    const { email } = notice
    if (email === null || email === '') return
    try {
        await enqueueMail(notice, email)
    } catch (err: unknown) {
        logger.warn(
            { err, userId: String(notice.userId) },
            'Sign-in method added: the notice was not enqueued',
        )
    }
}
