import { env } from 'node:process'

import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts). A provider is
// on when its three variables are set, off when none is; a partly filled one is a config error
// (app/modules/oauth/config.ts).
export const OAUTH_ENV_SPEC = declareEnv({
    GOOGLE_CLIENT_ID: 'disable',
    GOOGLE_CLIENT_SECRET: 'disable',
    GOOGLE_REDIRECT_URI: 'disable',
    FACEBOOK_CLIENT_ID: 'disable',
    FACEBOOK_CLIENT_SECRET: 'disable',
    FACEBOOK_REDIRECT_URI: 'disable',
    GITHUB_CLIENT_ID: 'disable',
    GITHUB_CLIENT_SECRET: 'disable',
    GITHUB_REDIRECT_URI: 'disable',
    GITLAB_CLIENT_ID: 'disable',
    GITLAB_CLIENT_SECRET: 'disable',
    GITLAB_REDIRECT_URI: 'disable',
    OAUTH_FRONTEND_SUCCESS_URL: 'default',
    OAUTH_FRONTEND_ERROR_URL: 'default',
    OAUTH_FRONTEND_LINK_PENDING_URL: 'default',
    OAUTH_FRONTEND_MFA_URL: 'default',
})

type Provider = 'google' | 'facebook' | 'github' | 'gitlab'

export interface OAuthProviderConfig {
    clientId: string
    clientSecret: string
    redirectUri: string
}

export interface OAuthConfig {
    google: OAuthProviderConfig
    facebook: OAuthProviderConfig
    github: OAuthProviderConfig
    gitlab: OAuthProviderConfig
    frontendSuccessUrl: string
    frontendErrorUrl: string
    /** A sign-in that waits for the link to be confirmed by mail. */
    frontendLinkPendingUrl: string
    /** The provider was right and the account has a second factor. */
    frontendMfaUrl: string
    /** Every partly configured provider, or `null`; the oauth module's startup check reports it. */
    configError: string | null
}

export function readOAuthConfig(source: NodeJS.ProcessEnv = env): OAuthConfig {
    const reader = createEnvReader(source, OAUTH_ENV_SPEC)
    const provider = (name: Provider): OAuthProviderConfig => {
        const prefix = name.toUpperCase()
        const id = `${prefix}_CLIENT_ID`
        const secret = `${prefix}_CLIENT_SECRET`
        const redirect = `${prefix}_REDIRECT_URI`
        // A partly filled provider stays off and is reported: never half a sign-in button.
        if (!reader.group(`OAuth provider ${name}`, [id, secret, redirect])) {
            return { clientId: '', clientSecret: '', redirectUri: '' }
        }
        return {
            clientId: reader.string(id, ''),
            clientSecret: reader.string(secret, ''),
            redirectUri: reader.string(redirect, ''),
        }
    }
    return {
        google: provider('google'),
        facebook: provider('facebook'),
        github: provider('github'),
        gitlab: provider('gitlab'),
        frontendSuccessUrl: reader.string('OAUTH_FRONTEND_SUCCESS_URL', '/?oauth=success'),
        frontendErrorUrl: reader.string('OAUTH_FRONTEND_ERROR_URL', '/?error=oauth_failed'),
        frontendLinkPendingUrl: reader.string(
            'OAUTH_FRONTEND_LINK_PENDING_URL',
            '/?oauth=link_pending',
        ),
        frontendMfaUrl: reader.string('OAUTH_FRONTEND_MFA_URL', '/login?mfa=required'),
        configError: reader.error,
    }
}

const oauthConfig: Readonly<OAuthConfig> = Object.freeze(readOAuthConfig())

export default oauthConfig
