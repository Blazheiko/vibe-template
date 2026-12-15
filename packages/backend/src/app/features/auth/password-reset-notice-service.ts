import { PRODUCT } from 'shared/product'

import appConfig from '#config/app.js'
import { signInMethodSources } from '#app/ports/index.js'
import { providerTitle } from '#app/shared/auth/oauth-provider-titles.js'
import { enqueueEmailNotice } from '#app/shared/notifications/queued-email-service.js'
import { renderBrandedEmail } from '#app/shared/notifications/email-templates.js'
import logger from '#vendor/utils/logger.js'
import type { UserId } from '#app/shared/domain/ids.js'

// A password reset does not
// remove the identities of OAuth providers linked to the account, and they keep signing in.
// Somebody who resets the password because the account was taken over must learn that: the
// reset answers with the providers still linked (the page shows them), and the mail that
// confirms the reset lists them and points to the account page, where they are removed.

export function renderPasswordResetNoticeEmail(notice: {
    name: string
    providers: readonly string[]
}): ReturnType<typeof renderBrandedEmail> {
    const url = `${appConfig.frontendUrl}/account`
    const reset = `The password of your ${PRODUCT.name} account was reset, and every other session was signed out.`
    const titles = notice.providers.map(providerTitle).join(', ')
    const linked =
        notice.providers.length === 0
            ? 'If it was not you, reset the password again and contact support.'
            : `These sign-in methods are still linked to the account and keep working after a password reset: ${titles}. If you do not recognise one, sign in and remove it on the account page.`
    return renderBrandedEmail({
        subject: 'Your password was reset',
        eyebrow: 'Security notice',
        title: 'Your password was reset',
        name: notice.name,
        intro: reset,
        action: { kind: 'link', url },
        footer: linked,
        textLines: [reset, '', linked, url],
    })
}

const enqueueMail = async (
    userId: UserId,
    to: string,
    name: string,
    providers: readonly string[],
): Promise<void> => {
    const content = renderPasswordResetNoticeEmail({ name, providers })
    await enqueueEmailNotice(
        { to, subject: content.subject, text: content.text, html: content.html },
        { userId },
    )
}

/**
 * The providers still linked after a committed reset, and the mail about it to the account's
 * address (none for an account without one), enqueued before this returns. Never fails the reset:
 * a read that fails answers an empty list, an enqueue that fails is logged.
 */
export async function announcePasswordReset(account: {
    userId: UserId
    email: string | null
    name: string
}): Promise<string[]> {
    let providers: string[] = []
    try {
        // The providers each module links (OAuth, app/ports); none without one.
        const linked = await Promise.all(
            signInMethodSources().map((source) => source.providers(account.userId)),
        )
        providers = [...new Set(linked.flat())].sort()
    } catch (err: unknown) {
        logger.warn(
            { err, userId: String(account.userId) },
            'Password reset: the linked sign-in methods could not be read',
        )
    }
    const { email } = account
    if (email !== null && email !== '') {
        try {
            await enqueueMail(account.userId, email, account.name, providers)
        } catch (err: unknown) {
            logger.warn(
                { err, userId: String(account.userId) },
                'Password reset: the notice was not enqueued',
            )
        }
    }
    return providers
}
