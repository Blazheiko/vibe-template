import { env } from 'node:process'
import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts).
export const REDIS_ENV_SPEC = declareEnv({
    REDIS_HOST: 'error',
    REDIS_PORT: 'error',
    // Empty: no AUTH.
    REDIS_PASSWORD: 'disable',
    REDIS_PREFIX: 'default',
    REDIS_COMMAND_TIMEOUT_MS: 'default',
    REDIS_LOGOUT_ALL_DEADLINE_MS: 'default',
})

const reader = createEnvReader(env, REDIS_ENV_SPEC)

// The prefix becomes part of every key and of the logout-all SCAN pattern, which
// sanitizeRedisKey checks against [A-Za-z0-9:_*-] and 86 characters; an unchecked prefix made
// every logout-all throw. `session:<21-char user token>:*` takes 31 of them, so 32 leave room.
const PREFIX_RE = /^[A-Za-z0-9:_-]{1,32}$/
const rawPrefix = reader.optional('REDIS_PREFIX')
const prefixError =
    rawPrefix === undefined || PREFIX_RE.test(rawPrefix)
        ? null
        : 'REDIS_PREFIX must be 1-32 characters of letters, digits, ":", "_" and "-"'

export default Object.freeze({
    port: reader.int('REDIS_PORT', 6379, { min: 1, max: 65535 }),
    host: reader.string('REDIS_HOST', '127.0.0.1', 'the host of Redis'),
    password: reader.optional('REDIS_PASSWORD') ?? null,
    keyPrefix: rawPrefix ?? 'uwebsocket:',
    /** Command timeout of the main (sessions, WS tokens) client. */
    commandTimeoutMs: reader.int('REDIS_COMMAND_TIMEOUT_MS', 500, { min: 1 }),
    /** Whole SCAN/DEL loop of destroyAllSessions (logoutAll). */
    logoutAllDeadlineMs: reader.int('REDIS_LOGOUT_ALL_DEADLINE_MS', 2000, { min: 1 }),
    configError: ((): string | null => {
        const problems = [reader.error, prefixError].filter((e): e is string => e !== null)
        return problems.length === 0 ? null : problems.join('; ')
    })(),
})
