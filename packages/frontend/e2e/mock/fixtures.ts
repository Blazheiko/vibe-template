import type { EntityId, IsoDateTime } from 'shared/brand'
import type {
    AuthMethodsResponse,
    InitResponse,
    LoginResponse,
    MfaStateResponse,
    OAuthProvidersResponse,
    PasskeyLoginOptionsResponse,
    ProfilePreferences,
} from 'shared/responses'

// The faked API answers the e2e specs share, as the server sends them. This module imports no
// Playwright runtime and only types from `shared`, so a Vitest spec
// (src/__tests__/e2e-fixtures.spec.ts) validates every value here against its response schema,
// and tsc checks each one against its response type.

// The response types brand ids and dates; a fixture names them by plain text.
export const entityId = (id: string): EntityId => id as EntityId
export const isoDateTime = (text: string): IsoDateTime => text as IsoDateTime

export const CSRF_TOKEN = 'a'.repeat(43)

/** A profile with no preference chosen. */
export const NO_PREFERENCES = {
    locale: null,
    timeZone: null,
    theme: null,
    colorTheme: null,
    fontSize: null,
} satisfies ProfilePreferences

type InitSuccess = Extract<InitResponse, { status: 'ok' }>
/** The user of a GET /main/init answer. */
export type InitUser = NonNullable<InitSuccess['user']>
/** A signed-in user as a spec hands it to `api.setSession`: the init user, profile optional. */
export type SessionUser = Omit<InitUser, 'preferences' | 'revision'> &
    Partial<Pick<InitUser, 'preferences' | 'revision'>>

/** When every faked account was created and last changed. */
export const ACCOUNT_TIMESTAMP = isoDateTime('2026-10-25T10:00:00.000Z')

/**
 * A session user with the fields every answer carrying the account has (`emailVerified`,
 * `createdAt`, `updatedAt`), then `fields`.
 */
export const sessionUser = (
    fields: Omit<SessionUser, 'id' | 'emailVerified' | 'createdAt' | 'updatedAt'> &
        Partial<Pick<SessionUser, 'emailVerified' | 'createdAt' | 'updatedAt'>> & { id: string },
): SessionUser => ({
    emailVerified: true,
    createdAt: ACCOUNT_TIMESTAMP,
    updatedAt: ACCOUNT_TIMESTAMP,
    ...fields,
    id: entityId(fields.id),
})

/** The init user of a session: no preference chosen, revision "0", unless the session says. */
export const initUser = (session: SessionUser): InitUser => ({
    preferences: NO_PREFERENCES,
    revision: '0',
    ...session,
})

export const WS_URL = 'ws://127.0.0.1:65535'
export const WS_TOKEN = 'e2eWsToken000001'

/** GET /main/init of a signed-in session. */
export const initAnswer = (session: SessionUser): InitResponse => ({
    status: 'ok',
    user: initUser(session),
    wsUrl: WS_URL,
    wsToken: WS_TOKEN,
    csrfToken: CSRF_TOKEN,
    storage: {},
})

/** The recovery state of a session signed in with a recovery code. */
export const RECOVERY = { expiresAt: isoDateTime('2026-11-22T12:15:00.000Z'), replaced: false }

/** GET /main/init of a recovery session: no WebSocket, `recovery` set. */
export const initRecoveryAnswer = (session: SessionUser): InitResponse => ({
    status: 'ok',
    user: initUser(session),
    csrfToken: CSRF_TOKEN,
    recovery: RECOVERY,
})

/** GET /main/init of an anonymous visitor (status 401): the CSRF token, nobody signed in. */
export const INIT_ANONYMOUS = {
    status: 'error',
    code: 'unauthorized',
    message: 'Unauthorized',
    csrfToken: CSRF_TOKEN,
} satisfies InitResponse

/**
 * A signed-in answer of an auth endpoint (sign-in, registration, second step), as the server
 * sends it.
 */
export const SIGNED_IN = {
    status: 'success',
    user: {
        id: entityId('1'),
        name: 'Jane',
        email: 'jane@example.com',
        role: 'user',
        emailVerified: true,
        createdAt: ACCOUNT_TIMESTAMP,
        updatedAt: ACCOUNT_TIMESTAMP,
    },
    wsUrl: WS_URL,
    wsToken: WS_TOKEN,
    csrfToken: CSRF_TOKEN,
} satisfies LoginResponse

/** GET /auth/methods: sign-in by phone number and SMS are on. */
export const AUTH_METHODS = {
    status: 'success',
    phonePasswordLogin: true,
    phoneSms: true,
} satisfies AuthMethodsResponse

/** POST /auth/mfa/state: this browser holds no second step. */
export const MFA_STATE_NONE = { status: 'none' } satisfies MfaStateResponse

/** POST /auth/passkey/options: a challenge for the passkey autofill that nobody answers. */
export const PASSKEY_OPTIONS = {
    status: 'success',
    challengeId: 'AAAAAAAAAAAAAAAAAAAAAA',
    options: {
        challenge: 'Y2hhbGxlbmdl',
        allowCredentials: [],
        userVerification: 'required',
    },
} satisfies PasskeyLoginOptionsResponse

/** GET /auth/oauth/providers: no social sign-in. */
export const NO_OAUTH_PROVIDERS = { status: 'ok', providers: [] } satisfies OAuthProvidersResponse
