import { afterEach, describe, expect, it, vi } from 'vitest'

// GET /auth/methods answers the two phone capabilities of the configuration.
afterEach(() => {
    delete process.env['AUTH_PHONE_ENABLED']
    delete process.env['AUTH_SMS_PROVIDER']
    vi.resetModules()
})

describe('SignInController.methods', () => {
    it.each([
        ['false', 'unsupported', false, false],
        ['true', 'unsupported', true, false],
        ['true', 'fake', true, true],
    ] as const)(
        'AUTH_PHONE_ENABLED=%s, AUTH_SMS_PROVIDER=%s',
        async (phone, provider, phonePasswordLogin, phoneSms) => {
            process.env['AUTH_PHONE_ENABLED'] = phone
            process.env['AUTH_SMS_PROVIDER'] = provider
            const { default: SignInController } = await import('./sign-in-controller.js')
            const { AuthMethodsResponseSchema } = await import('shared/responses')

            const response = SignInController.methods()

            expect(response).toEqual({ status: 'success', phonePasswordLogin, phoneSms })
            expect(AuthMethodsResponseSchema.allows(response)).toBe(true)
        },
    )
})
