import { type } from '@arktype/type'
import { PRODUCT } from 'shared/product'

import appConfig from '#config/app.js'
import { providerTitle } from '#app/shared/auth/oauth-provider-titles.js'
import {
    mailSafeDisplayName,
    renderBrandedEmail,
} from '#app/shared/notifications/email-templates.js'
import {
    defineTokenLinkEmailJob,
    type RenderedMail,
} from '#app/shared/notifications/queued-email-service.js'

import { oauthLinkVerificationRepository } from './oauth-link-verification-repository.js'

// The mail that links a provider's identity to the existing account with its address (a
// sign-in through another provider showed that address): a job of the `oauth` module, registered
// at the `queue-jobs` slot through app/modules/oauth/queue-jobs.ts.

export function buildOAuthLinkUrl(token: string): string {
    return `${appConfig.frontendUrl}/oauth/link/confirm?token=${encodeURIComponent(token)}`
}

export interface OAuthLinkMailData {
    provider: string
    /** The provider's profile name: outside data, quoted only when it is harmless. */
    providerName: string
    /** The account's name, or '' for an account whose address is not confirmed. */
    addresseeName: string
}

export function renderOAuthLinkEmail(rawToken: string, data: OAuthLinkMailData): RenderedMail {
    const linkProviderTitle = providerTitle(data.provider)
    const url = buildOAuthLinkUrl(rawToken)
    // The profile name is the provider's user's own text; it is quoted only
    // when it cannot pass for a link or an address.
    const profileName = mailSafeDisplayName(data.providerName)
    const whose =
        profileName === null
            ? `a ${linkProviderTitle} account`
            : `the ${linkProviderTitle} account "${profileName}"`
    return renderBrandedEmail({
        subject: `Link ${linkProviderTitle} to your account`,
        eyebrow: 'Sign-in method',
        title: `Link ${linkProviderTitle} to your account`,
        name: data.addresseeName,
        intro: `Somebody signed in with ${whose} that uses this email address. Open the link in the same browser to link it to your ${PRODUCT.name} account.`,
        action: { kind: 'button', label: `Link ${linkProviderTitle}`, url },
        footer: 'This link expires in 30 minutes and works only in the browser where the sign-in started. If it was not you, ignore this email: nothing is linked without it.',
        textLines: [
            `Somebody signed in with ${whose} that uses this email address.`,
            `To link it to your ${PRODUCT.name} account, open this link in the same browser:`,
            url,
            '',
            'This link expires in 30 minutes. If it was not you, ignore this email.',
        ],
    })
}

export const oauthVerifyLinkEmailJob = defineTokenLinkEmailJob({
    name: 'oauth.verify-link',
    repository: oauthLinkVerificationRepository,
    data: type({ provider: 'string', providerName: 'string', addresseeName: 'string' }),
    render: renderOAuthLinkEmail,
})
