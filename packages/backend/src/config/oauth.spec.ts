import { describe, expect, it } from 'vitest'

import { readOAuthConfig } from './oauth.js'

// A provider is a group: all three variables, or none.
describe('readOAuthConfig', () => {
    it('has every provider off without an error when nothing is set', () => {
        const config = readOAuthConfig({ GOOGLE_CLIENT_ID: '', GITHUB_REDIRECT_URI: ' ' })
        expect(config.google).toEqual({ clientId: '', clientSecret: '', redirectUri: '' })
        expect(config.configError).toBeNull()
    })

    it('reads a complete provider', () => {
        const config = readOAuthConfig({
            GITHUB_CLIENT_ID: 'id',
            GITHUB_CLIENT_SECRET: 'secret',
            GITHUB_REDIRECT_URI: 'https://app.test/cb',
        })
        expect(config.github).toEqual({
            clientId: 'id',
            clientSecret: 'secret',
            redirectUri: 'https://app.test/cb',
        })
        expect(config.configError).toBeNull()
    })

    it('reports every partly configured provider, each with what it misses, and keeps it off', () => {
        const config = readOAuthConfig({
            GOOGLE_CLIENT_ID: 'id',
            GOOGLE_CLIENT_SECRET: 'secret',
            GITLAB_REDIRECT_URI: 'https://app.test/cb',
        })
        expect(config.google.clientId).toBe('')
        expect(config.configError).toBe(
            'OAuth provider google is partly configured: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET are set, missing GOOGLE_REDIRECT_URI (set them, or clear GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET to turn OAuth provider google off); ' +
                'OAuth provider gitlab is partly configured: GITLAB_REDIRECT_URI is set, missing GITLAB_CLIENT_ID, GITLAB_CLIENT_SECRET (set them, or clear GITLAB_REDIRECT_URI to turn OAuth provider gitlab off)',
        )
    })

    it('takes an empty frontend URL as its default', () => {
        expect(readOAuthConfig({ OAUTH_FRONTEND_SUCCESS_URL: '' }).frontendSuccessUrl).toBe(
            '/?oauth=success',
        )
    })
})
