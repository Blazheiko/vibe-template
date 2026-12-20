import { describe, expect, it } from 'vitest'

import { readMailConfig } from './mail.js'

describe('readMailConfig', () => {
    it('is off without an error by default, the empty lines of the template included', () => {
        const config = readMailConfig({
            SMTP_ENABLED: 'false',
            SMTP_HOST: '',
            SMTP_PORT: '',
            SMTP_USER: '',
            SMTP_PASSWORD: '',
            SMTP_FROM_EMAIL: '',
        })
        expect(config.enabled).toBe(false)
        expect(config.port).toBe(587)
        expect(config.configError).toBeNull()
    })

    it('reads a server with its sender and login', () => {
        const config = readMailConfig({
            SMTP_ENABLED: 'true',
            SMTP_HOST: 'smtp.example.com',
            SMTP_FROM_EMAIL: 'noreply@example.com',
            SMTP_USER: 'u',
            SMTP_PASSWORD: 'p',
        })
        expect(config).toMatchObject({ enabled: true, host: 'smtp.example.com', user: 'u' })
        expect(config.configError).toBeNull()
    })

    it('reports a server without a sender and a login without a password at once', () => {
        expect(readMailConfig({ SMTP_HOST: 'smtp.example.com', SMTP_USER: 'u' }).configError).toBe(
            'SMTP is partly configured: SMTP_HOST is set, missing SMTP_FROM_EMAIL (set them, or clear SMTP_HOST to turn SMTP off); ' +
                'SMTP login is partly configured: SMTP_USER is set, missing SMTP_PASSWORD (set them, or clear SMTP_USER to turn SMTP login off)',
        )
    })

    it('reports SMTP_ENABLED=true with no server', () => {
        expect(readMailConfig({ SMTP_ENABLED: 'true' }).configError).toBe(
            'SMTP_ENABLED=true needs SMTP_HOST and SMTP_FROM_EMAIL',
        )
    })
})
