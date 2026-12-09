import { describe, expect, it } from 'vitest'
import {
    AuthMethodsResponseSchema,
    InitResponseSchema,
    LoginResponseSchema,
    MfaStateResponseSchema,
    OAuthProvidersResponseSchema,
    PasskeyLoginOptionsResponseSchema,
    RegisterResponseSchema,
    type LoginResponse,
} from 'shared/responses'
import {
    AUTH_METHODS,
    INIT_ANONYMOUS,
    initAnswer,
    initRecoveryAnswer,
    MFA_STATE_NONE,
    NO_OAUTH_PROVIDERS,
    PASSKEY_OPTIONS,
    RECOVERY,
    sessionUser,
    SIGNED_IN,
} from '../../e2e/mock/fixtures'

// The faked answers of the Playwright mock specs are only faithful while they match the contract
// the server answers with: a field the contract adds is missing from the mocks unless something
// fails. This spec is that failure, in the unit run instead of a silently wrong e2e test.

/** A response schema as a function: the value, or ArkType's errors (an array with a summary). */
type Schema = (value: unknown) => unknown

/** The schema's problems with `value`, or null when it passes. */
const problems = (schema: Schema, value: unknown): string | null => {
    const out = schema(value)
    return Array.isArray(out) && 'summary' in out ? String(out.summary) : null
}

const withoutCreatedAt = <T extends { createdAt: unknown }>(user: T): Omit<T, 'createdAt'> => {
    const rest: Partial<T> = { ...user }
    delete rest.createdAt
    return rest as Omit<T, 'createdAt'>
}

describe('e2e mock fixtures follow the shared response schemas', () => {
    it.each([
        ['SIGNED_IN as POST /auth/login (and /auth/mfa/verify)', LoginResponseSchema, SIGNED_IN],
        ['SIGNED_IN as a registration', RegisterResponseSchema, SIGNED_IN],
        [
            'SIGNED_IN with a recovery code',
            LoginResponseSchema,
            { ...SIGNED_IN, recovery: RECOVERY },
        ],
        ['GET /main/init of the SIGNED_IN user', InitResponseSchema, initAnswer(SIGNED_IN.user)],
        [
            'GET /main/init of a session user with defaults',
            InitResponseSchema,
            initAnswer(
                sessionUser({ id: '7', name: 'Staff', email: 'staff@example.test', role: 'admin' }),
            ),
        ],
        [
            'GET /main/init of a phone-only session user',
            InitResponseSchema,
            initAnswer(sessionUser({ id: '8', name: 'Phone', email: '', phone: '+380501112233' })),
        ],
        [
            'GET /main/init of a recovery session',
            InitResponseSchema,
            initRecoveryAnswer(SIGNED_IN.user),
        ],
        ['GET /main/init of an anonymous visitor', InitResponseSchema, INIT_ANONYMOUS],
        ['GET /auth/methods', AuthMethodsResponseSchema, AUTH_METHODS],
        ['POST /auth/mfa/state', MfaStateResponseSchema, MFA_STATE_NONE],
        ['POST /auth/passkey/options', PasskeyLoginOptionsResponseSchema, PASSKEY_OPTIONS],
        ['GET /auth/oauth/providers', OAuthProvidersResponseSchema, NO_OAUTH_PROVIDERS],
    ] as const)('%s', (_name, schema, fixture) => {
        expect(problems(schema as Schema, fixture)).toBeNull()
    })

    // Negative control: the checks above are not vacuous. A user without `createdAt` is refused
    // by both schemas and by the response type.
    it('refuses a signed-in answer whose user lacks createdAt', () => {
        const stale = { ...SIGNED_IN, user: withoutCreatedAt(SIGNED_IN.user) }
        expect(problems(LoginResponseSchema, stale)).toMatch(/createdAt/)

        // @ts-expect-error the response type requires createdAt too, so tsc refuses the stale shape
        const typed: LoginResponse = stale
        expect(typed).toBe(stale)
    })

    it('refuses an init answer whose user lacks createdAt', () => {
        const answer = initAnswer(SIGNED_IN.user)
        if (answer.status !== 'ok' || answer.user === undefined) throw new Error('a signed-in init')
        const stale = { ...answer, user: withoutCreatedAt(answer.user) }
        expect(problems(InitResponseSchema, stale)).toMatch(/createdAt/)
    })
})
