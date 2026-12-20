import { duration } from 'metautil'
import { ms, toSecondsCeil, type Seconds } from 'shared/brand'
import { env } from 'node:process'

import appConfig from '#config/app.js'
import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'
import { parseInteger } from '#vendor/utils/env/read-int.js'

// Without the __Host- prefix: a local HTTP setup, where the prefix (Secure only) is not usable.
const PLAIN_COOKIE_NAME = 'uapi'
const HOST_PREFIXED_COOKIE_NAME = '__Host-uapi'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts).
export const SESSION_ENV_SPEC = declareEnv({
    SESSION_COOKIE_HOST_PREFIX: 'default',
    SESSION_ANON_TTL: 'default',
    SESSION_MAX_AGE_DAYS: 'default',
    SESSION_TOKEN_CHECK_TIMEOUT_MS: 'default',
})

const reader = createEnvReader(env, SESSION_ENV_SPEC)
const useHostPrefix = reader.bool('SESSION_COOKIE_HOST_PREFIX', appConfig.isProductionLike)

const cookieName = useHostPrefix ? HOST_PREFIXED_COOKIE_NAME : PLAIN_COOKIE_NAME

// Anonymous sessions live in a signed cookie and reach Redis only when they
// store data; either way they expire after this, sliding with use.
const ANON_AGE_DEFAULT = '2h'
const readAnonAge = (): Seconds => {
    const raw = reader.optional('SESSION_ANON_TTL')
    const anonMs = ms(duration(raw ?? ANON_AGE_DEFAULT))
    // A duration is rounded up into seconds; under one second it is refused, as
    // it was when it rounded down to 0.
    if (!Number.isFinite(anonMs) || anonMs < 1000) {
        // Thrown at import, as the session store and the CLI scripts read it without the startup check.
        throw new Error(
            `SESSION_ANON_TTL must be a positive duration (e.g. 2h, 30m), got "${String(raw)}"`,
        )
    }
    return toSecondsCeil(anonMs)
}

// ADR 0002: every authenticated request waits for one users.session_token read. A
// database that accepts the connection but never answers must end in a 503, not in a
// request that waits forever, and the stuck query must not keep its connection: the
// session-check pool turns this value into statement_timeout (see
// database/session-check-db.ts).
const TOKEN_CHECK_TIMEOUT_DEFAULT_MS = 2000
const TOKEN_CHECK_TIMEOUT_MAX_MS = 60_000

export const readTokenCheckTimeoutMs = (source: NodeJS.ProcessEnv = env): number => {
    const { value, error } = parseInteger(
        'SESSION_TOKEN_CHECK_TIMEOUT_MS',
        source['SESSION_TOKEN_CHECK_TIMEOUT_MS'],
        TOKEN_CHECK_TIMEOUT_DEFAULT_MS,
        { min: 1, max: TOKEN_CHECK_TIMEOUT_MAX_MS },
    )
    if (error !== null) throw new Error(error)
    return value
}

export default Object.freeze({
    storage: 'redis',
    cookieName,
    useHostPrefix,
    /** Lifetime of a stored session, sliding with every request (24 h). */
    ageSeconds: toSecondsCeil(ms(duration('24h'))),
    /** Lifetime of an anonymous session (SESSION_ANON_TTL, default 2h). */
    anonAgeSeconds: readAnonAge(),
    /** Deadline of the users.session_token lookup, in ms (SESSION_TOKEN_CHECK_TIMEOUT_MS, default 2000). */
    tokenCheckTimeoutMs: readTokenCheckTimeoutMs(),
    /**
     * The absolute lifetime of a stored session, from its createdAt, in days
     * (SESSION_MAX_AGE_DAYS, default 30). The 24 h TTL slides with every request; this does not.
     */
    maxAgeDays: reader.int('SESSION_MAX_AGE_DAYS', 30, { min: 1, max: 3650 }),

    /**
     * Configuration for session cookie and the cookie store
     */
    cookie: {
        path: '/',
        httpOnly: true,
        secure: appConfig.secureCookies,
        sameSite: 'Lax' as const, // 'Strict' || 'Lax' . 'None' is not secure use only for CSRF protection
    },

    /** Every unreadable SESSION_* value, or `null`; `validateRuntimeConfig` reports it. */
    configError: reader.error,
})
