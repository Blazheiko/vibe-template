import { afterEach, describe, expect, it, vi } from 'vitest'

// feat-351 (Р1): two phone capabilities. Sign-in by number and password needs only
// AUTH_PHONE_ENABLED; everything that sends a code also needs an implemented SMS provider.
const loadAuthConfig = async (phone: string | undefined, provider: string | undefined) => {
    vi.resetModules()
    if (phone === undefined) delete process.env['AUTH_PHONE_ENABLED']
    else process.env['AUTH_PHONE_ENABLED'] = phone
    if (provider === undefined) delete process.env['AUTH_SMS_PROVIDER']
    else process.env['AUTH_SMS_PROVIDER'] = provider
    const { authConfig } = await import('./auth.js')
    return authConfig
}

afterEach(() => {
    delete process.env['AUTH_PHONE_ENABLED']
    delete process.env['AUTH_SMS_PROVIDER']
    vi.resetModules()
})

describe('authConfig phone capabilities', () => {
    it.each([
        // phone, provider, phonePasswordLogin, phoneSms
        [undefined, undefined, false, false],
        ['false', 'fake', false, false],
        ['true', undefined, true, false],
        ['true', 'unsupported', true, false],
        ['true', '', true, false],
        ['true', 'fake', true, true],
        ['true', 'twilo', true, false],
        ['true', 'Fake', true, false],
    ] as const)(
        'AUTH_PHONE_ENABLED=%j, AUTH_SMS_PROVIDER=%j → login %s, sms %s',
        async (phone, provider, phonePasswordLogin, phoneSms) => {
            const config = await loadAuthConfig(phone, provider)
            expect(config.phonePasswordLogin).toBe(phonePasswordLogin)
            expect(config.phoneSms).toBe(phoneSms)
        },
    )

    it('names an implemented provider and keeps an unknown one raw for the start-up check', async () => {
        expect((await loadAuthConfig('true', 'fake')).smsProviderName).toBe('fake')
        const unknown = await loadAuthConfig('true', 'twilo')
        expect(unknown.smsProviderName).toBeNull()
        expect(unknown.smsProvider).toBe('twilo')
        const unset = await loadAuthConfig('true', undefined)
        expect(unset.smsProviderName).toBeNull()
        expect(unset.smsProvider).toBe('unsupported')
    })
})
