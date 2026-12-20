import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { itWithModule, moduleInstalled } from '../../test-support/modules.js'
import { applyDocRoutesEnv, DOC_ROUTES_CASES } from '../../test-support/doc-routes-cases.js'

const ORIGINAL_ENV = { ...process.env }

function restoreEnv(): void {
    for (const key of Object.keys(process.env)) {
        if (!(key in ORIGINAL_ENV)) {
            delete process.env[key]
        }
    }

    Object.assign(process.env, ORIGINAL_ENV)
}

// Production-like cases below need a CSRF allowlist to get past the CSRF check, the MFA
// encryption keys to get past the MFA check, the queue keys and a passkey RP.
beforeEach(() => {
    process.env['CSRF_ALLOWED_ORIGINS'] = 'https://app.test'
    process.env['MFA_ENCRYPTION_KEYS'] = `k1:${Buffer.alloc(32, 7).toString('base64')}`
    process.env['QUEUE_PAYLOAD_KEYS'] = `k1:${Buffer.alloc(32, 8).toString('base64')}`
    process.env['QUEUE_DEDUPE_KEY'] = Buffer.alloc(32, 9).toString('base64')
    process.env['WEBAUTHN_RP_ID'] = 'app.test'
    process.env['WEBAUTHN_ORIGINS'] = 'https://app.test'
})

afterEach(() => {
    vi.resetModules()
    vi.restoreAllMocks()
    restoreEnv()
})

// SMS flows, and the OTP key they need, are on only with a provider.
function enableFakeSms(): void {
    process.env['AUTH_SMS_PROVIDER'] = 'fake'
    process.env['AUTH_SMS_PROVIDER_ALLOW_FAKE'] = 'true'
    process.env['AUTH_FAKE_SMS_CODE'] = '123456'
}

describe('validateRuntimeConfig', () => {
    it.each(['twilo', 'Fake', 'FAKE'])('refuses the unknown SMS provider %s', async (name) => {
        process.env['AUTH_SMS_PROVIDER'] = name
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(`AUTH_SMS_PROVIDER=${name} is not a known provider: fake, unsupported`)
    })

    it('phone without a provider needs no OTP key and warns that SMS is off', async () => {
        process.env['AUTH_PHONE_ENABLED'] = 'true'
        process.env['AUTH_SMS_PROVIDER'] = 'unsupported'
        delete process.env['AUTH_OTP_HMAC_KEY']
        delete process.env['APP_KEY']
        const { default: logger } = await import('#logger')
        const warn = vi.spyOn(logger, 'warn')
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('phone sign-in by password only'))
    })

    it('phone with the fake provider still needs the OTP key', async () => {
        process.env['AUTH_PHONE_ENABLED'] = 'true'
        enableFakeSms()
        delete process.env['AUTH_OTP_HMAC_KEY']
        delete process.env['APP_KEY']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow('Phone authentication requires AUTH_OTP_HMAC_KEY or APP_KEY for OTP hashing')
    })

    it('allows unsupported provider by default', async () => {
        delete process.env['AUTH_SMS_PROVIDER']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
    })

    it('rejects phone auth when neither AUTH_OTP_HMAC_KEY nor APP_KEY is configured', async () => {
        process.env['AUTH_PHONE_ENABLED'] = 'true'
        enableFakeSms()
        delete process.env['AUTH_OTP_HMAC_KEY']
        delete process.env['APP_KEY']

        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow('Phone authentication requires AUTH_OTP_HMAC_KEY or APP_KEY for OTP hashing')
    })

    it('rejects short OTP hashing secrets for phone auth', async () => {
        process.env['AUTH_PHONE_ENABLED'] = 'true'
        enableFakeSms()
        process.env['AUTH_OTP_HMAC_KEY'] = 'short-secret'

        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(
            'Phone authentication requires AUTH_OTP_HMAC_KEY or APP_KEY to be at least 32 characters long',
        )
    })

    it('allows phone auth when AUTH_OTP_HMAC_KEY is explicitly configured', async () => {
        process.env['AUTH_PHONE_ENABLED'] = 'true'
        enableFakeSms()
        process.env['AUTH_OTP_HMAC_KEY'] = 'c'.repeat(32)

        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
    })

    it('rejects fake provider without explicit allow flag', async () => {
        process.env['AUTH_SMS_PROVIDER'] = 'fake'
        process.env['AUTH_FAKE_SMS_CODE'] = '654321'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow('AUTH_SMS_PROVIDER=fake requires AUTH_SMS_PROVIDER_ALLOW_FAKE=true')
    })

    it('rejects fake provider in production-like environments even when allow flag is set', async () => {
        process.env['AUTH_SMS_PROVIDER'] = 'fake'
        process.env['AUTH_SMS_PROVIDER_ALLOW_FAKE'] = 'true'
        process.env['AUTH_FAKE_SMS_CODE'] = '654321'
        process.env['APP_ENV'] = 'prod'
        process.env['APP_URL'] = 'https://app.example.com'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow('AUTH_SMS_PROVIDER=fake is forbidden in production-like environments')
    })

    it('rejects fake provider when AUTH_FAKE_SMS_CODE is not explicitly set', async () => {
        process.env['AUTH_SMS_PROVIDER'] = 'fake'
        process.env['AUTH_SMS_PROVIDER_ALLOW_FAKE'] = 'true'
        process.env['APP_ENV'] = 'local'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(
            'AUTH_FAKE_SMS_CODE must be explicitly set when AUTH_SMS_PROVIDER=fake is enabled',
        )
    })

    it('allows fake provider only with explicit allow flag, explicit code, and non-production env', async () => {
        process.env['AUTH_SMS_PROVIDER'] = 'fake'
        process.env['AUTH_SMS_PROVIDER_ALLOW_FAKE'] = 'true'
        process.env['AUTH_FAKE_SMS_CODE'] = '654321'
        process.env['APP_ENV'] = 'development'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
    })

    it.each([
        [{ APP_ENV: 'production' }, 'APP_ENV=production'],
        [{ APP_ENV: 'prod' }, 'APP_ENV=prod'],
        [{ NODE_ENV: 'production' }, 'NODE_ENV=production'],
    ])('refuses a production name with APP_IS_PRODUCTION=false: %j', async (names, named) => {
        delete process.env['APP_ENV']
        Object.assign(process.env, names, { APP_IS_PRODUCTION: 'false' })
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(`Invalid app configuration: APP_IS_PRODUCTION=false contradicts ${named}`)
    })

    it('treats APP_IS_PRODUCTION=true as authoritative', async () => {
        process.env['AUTH_SMS_PROVIDER'] = 'fake'
        process.env['AUTH_SMS_PROVIDER_ALLOW_FAKE'] = 'true'
        process.env['AUTH_FAKE_SMS_CODE'] = '654321'
        process.env['APP_ENV'] = 'dev'
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow('AUTH_SMS_PROVIDER=fake is forbidden in production-like environments')
    })

    it('rejects SESSION_COOKIE_HOST_PREFIX=true when session cookie cannot be Secure', async () => {
        process.env['APP_ENV'] = 'local'
        process.env['SESSION_COOKIE_HOST_PREFIX'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(
            'SESSION_COOKIE_HOST_PREFIX=true requires the session cookie to be served with Secure=true',
        )
    })

    it('rejects SESSION_COOKIE_HOST_PREFIX=true when APP_URL is not https', async () => {
        process.env['APP_ENV'] = 'prod'
        process.env['SESSION_COOKIE_HOST_PREFIX'] = 'true'
        process.env['APP_URL'] = 'http://app.example.com'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow('SESSION_COOKIE_HOST_PREFIX=true requires APP_URL to use https://')
    })

    // feat-206 (L-5)
    it.each([
        ['APP_IS_PRODUCTION=true', { APP_ENV: 'local', APP_IS_PRODUCTION: 'true' }],
        ['APP_ENV=prod', { APP_ENV: 'prod' }],
    ])('refuses to start with SESSION_COOKIE_HOST_PREFIX=false when %s', async (_label, vars) => {
        Object.assign(process.env, vars)
        process.env['SESSION_COOKIE_HOST_PREFIX'] = 'false'
        process.env['APP_URL'] = 'https://app.example.com'
        delete process.env['AUTH_SMS_PROVIDER']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow('SESSION_COOKIE_HOST_PREFIX=false is forbidden in production-like environments')
    })

    it('serves a Secure __Host- cookie when APP_IS_PRODUCTION=true and APP_ENV=local', async () => {
        process.env['APP_ENV'] = 'local'
        process.env['APP_IS_PRODUCTION'] = 'true'
        delete process.env['SESSION_COOKIE_HOST_PREFIX']
        process.env['APP_URL'] = 'https://app.example.com'
        delete process.env['AUTH_SMS_PROVIDER']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        const { default: sessionConfig } = await import('#config/session.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
        expect(sessionConfig.cookie.secure).toBe(true)
        expect(sessionConfig.cookieName).toBe('__Host-uapi')
    })

    it('keeps the plain cookie outside production-like environments', async () => {
        process.env['APP_ENV'] = 'local'
        process.env['APP_IS_PRODUCTION'] = 'false'
        process.env['SESSION_COOKIE_HOST_PREFIX'] = 'false'
        delete process.env['AUTH_SMS_PROVIDER']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        const { default: sessionConfig } = await import('#config/session.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
        expect(sessionConfig.cookie.secure).toBe(false)
        expect(sessionConfig.cookieName).toBe('uapi')
    })

    it('allows SESSION_COOKIE_HOST_PREFIX=true with Secure cookie and https APP_URL', async () => {
        process.env['APP_ENV'] = 'prod'
        process.env['SESSION_COOKIE_HOST_PREFIX'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        delete process.env['AUTH_SMS_PROVIDER']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
    })
})

describe('rate limit configuration', () => {
    it.each([
        ['HTTP_GLOBAL_RATE_LIMIT_MAX', '-1'],
        ['HTTP_GLOBAL_RATE_LIMIT_MAX', '1.5'],
        ['HTTP_GLOBAL_RATE_LIMIT_MAX', 'Infinity'],
        ['HTTP_GLOBAL_RATE_LIMIT_MAX', 'abc'],
        ['HTTP_GLOBAL_RATE_LIMIT_WINDOW_MS', '0'],
        ['WS_UPGRADE_RATE_LIMIT_WINDOW_MS', '1e3'],
        ['WS_UPGRADE_RATE_LIMIT_MAX', 'NaN'],
        ['RATE_LIMIT_REDIS_TIMEOUT_MS', '0'],
        ['RATE_LIMIT_REDIS_TIMEOUT_MS', '50ms'],
    ])('rejects %s=%s at startup', async (name, value) => {
        process.env[name] = value
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(`Invalid rate limit configuration: ${name} must be an integer`)
    })

    it('accepts MAX=0 (disabled) and positive windows', async () => {
        process.env['HTTP_GLOBAL_RATE_LIMIT_MAX'] = '0'
        process.env['WS_UPGRADE_RATE_LIMIT_WINDOW_MS'] = '1000'
        const { default: rateLimitConfig } = await import('#config/rate-limit.js')
        expect(rateLimitConfig.configError).toBeNull()
        expect(rateLimitConfig.httpGlobal.max).toBe(0)
        expect(rateLimitConfig.wsUpgrade.windowMs).toBe(1000)
    })

    // 50 ms gave intermittent 503s on login and registration on a loaded machine; the
    // default is now the timeout of the main Redis client.
    it('defaults RATE_LIMIT_REDIS_TIMEOUT_MS to 500, as REDIS_COMMAND_TIMEOUT_MS', async () => {
        delete process.env['RATE_LIMIT_REDIS_TIMEOUT_MS']
        delete process.env['REDIS_COMMAND_TIMEOUT_MS']
        const { default: rateLimitConfig } = await import('#config/rate-limit.js')
        const { default: redisConfig } = await import('#config/redis.js')
        expect(rateLimitConfig.redisTimeoutMs).toBe(500)
        expect(rateLimitConfig.redisTimeoutMs).toBe(redisConfig.commandTimeoutMs)
    })
})

describe('getProxyWarning', () => {
    const load = async () => (await import('./validate-runtime-config.js')).getProxyWarning()

    it('is silent outside production-like environments', async () => {
        process.env['APP_IS_PRODUCTION'] = 'false'
        process.env['TRUST_PROXY'] = 'false'
        expect(await load()).toBeNull()
    })

    it('warns in production when the proxy is not trusted', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['TRUST_PROXY'] = 'false'
        expect(await load()).toContain('TRUST_PROXY=false')
    })

    it('warns in production when TRUST_PROXY=true has no CIDRs', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['TRUST_PROXY'] = 'true'
        process.env['TRUSTED_PROXY_CIDRS'] = ''
        expect(await load()).toContain('TRUSTED_PROXY_CIDRS is empty')
    })

    it('is silent when the proxy is trusted', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['TRUST_PROXY'] = 'true'
        process.env['TRUSTED_PROXY_CIDRS'] = '10.0.0.0/8'
        expect(await load()).toBeNull()
    })

    // A unix socket has no peer address; only the explicit flag trusts the proxy.
    it('warns in production for a unix socket without TRUST_UNIX_SOCKET_PROXY', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['APP_UNIX_PATH'] = '/tmp/app.sock'
        process.env['TRUST_UNIX_SOCKET_PROXY'] = 'false'
        try {
            expect(await load()).toContain('TRUST_UNIX_SOCKET_PROXY')
        } finally {
            delete process.env['APP_UNIX_PATH']
            delete process.env['TRUST_UNIX_SOCKET_PROXY']
        }
    })

    it('is silent for a unix socket with TRUST_UNIX_SOCKET_PROXY, whatever TRUST_PROXY says', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['APP_UNIX_PATH'] = '/tmp/app.sock'
        process.env['TRUST_UNIX_SOCKET_PROXY'] = 'true'
        process.env['TRUST_PROXY'] = 'false'
        try {
            expect(await load()).toBeNull()
        } finally {
            delete process.env['APP_UNIX_PATH']
            delete process.env['TRUST_UNIX_SOCKET_PROXY']
        }
    })
})

describe('Redis main client configuration', () => {
    it('uses the defaults when the variables are not set', async () => {
        delete process.env['REDIS_COMMAND_TIMEOUT_MS']
        delete process.env['REDIS_LOGOUT_ALL_DEADLINE_MS']
        const { default: redisConfig } = await import('#config/redis.js')
        expect(redisConfig.commandTimeoutMs).toBe(500)
        expect(redisConfig.logoutAllDeadlineMs).toBe(2000)
        expect(redisConfig.configError).toBeNull()
    })

    it('reads valid values', async () => {
        process.env['REDIS_COMMAND_TIMEOUT_MS'] = '250'
        process.env['REDIS_LOGOUT_ALL_DEADLINE_MS'] = '5000'
        const { default: redisConfig } = await import('#config/redis.js')
        expect(redisConfig.commandTimeoutMs).toBe(250)
        expect(redisConfig.logoutAllDeadlineMs).toBe(5000)
    })

    it.each([
        ['REDIS_COMMAND_TIMEOUT_MS', '0'],
        ['REDIS_COMMAND_TIMEOUT_MS', 'abc'],
        ['REDIS_LOGOUT_ALL_DEADLINE_MS', '-1'],
        ['REDIS_LOGOUT_ALL_DEADLINE_MS', '1.5'],
    ])('rejects %s=%s at startup', async (name, value) => {
        process.env[name] = value
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(`Invalid Redis configuration: ${name} must be an integer >= 1`)
    })

    // The prefix is part of every key and of the logout-all SCAN pattern.
    it.each(['app.prod:', 'with space', 'x'.repeat(33), 'star*'])(
        'rejects REDIS_PREFIX=%s at startup',
        async (value) => {
            process.env['REDIS_PREFIX'] = value
            try {
                const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
                expect(() => {
                    validateRuntimeConfig()
                }).toThrow('Invalid Redis configuration: REDIS_PREFIX must be 1-32 characters')
            } finally {
                delete process.env['REDIS_PREFIX']
            }
        },
    )

    it.each(['uwebsocket:', 'app_1-prod:', 'e2e-live-1793790813000:'])(
        'accepts REDIS_PREFIX=%s',
        async (value) => {
            process.env['REDIS_PREFIX'] = value
            try {
                const { default: redisConfig } = await import('#config/redis.js')
                expect(redisConfig.keyPrefix).toBe(value)
                expect(redisConfig.configError).toBeNull()
            } finally {
                delete process.env['REDIS_PREFIX']
            }
        },
    )
})

describe('SESSION_MAX_AGE_DAYS (feat-111)', () => {
    afterEach(() => {
        delete process.env['SESSION_MAX_AGE_DAYS']
    })

    it('defaults to 30 days', async () => {
        const { default: sessionConfig } = await import('#config/session.js')
        expect(sessionConfig.maxAgeDays).toBe(30)
    })

    it.each(['0', '-1', 'abc', '3651'])('rejects %s at startup', async (value) => {
        process.env['SESSION_MAX_AGE_DAYS'] = value
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(/Invalid session configuration: SESSION_MAX_AGE_DAYS/)
    })
})

describe('CSRF startup checks', () => {
    const run = async (): Promise<string[]> => {
        const { default: logger } = await import('#logger')
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        validateRuntimeConfig()
        return warn.mock.calls.map((call) => String(call[0]))
    }

    it('rejects a production-like start without CSRF_ALLOWED_ORIGINS', async () => {
        delete process.env['CSRF_ALLOWED_ORIGINS']
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        await expect(run()).rejects.toThrow(
            'Invalid CSRF configuration: CSRF_ALLOWED_ORIGINS must be set in production-like environments',
        )
    })

    it('refuses a production-like start with CSRF_ENFORCE=false', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        process.env['CSRF_ENFORCE'] = 'false'
        await expect(run()).rejects.toThrow(
            'Invalid CSRF configuration: CSRF_ENFORCE=false in a production-like environment',
        )
    })

    it('warns when production-like runs with CSRF_ENFORCE=false and CSRF_ALLOW_INSECURE=true', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        process.env['CSRF_ENFORCE'] = 'false'
        process.env['CSRF_ALLOW_INSECURE'] = 'true'
        expect(await run()).toContain(
            'CSRF_ENFORCE=false: CSRF protection is off, violations are only logged, not rejected',
        )
    })

    it('warns at a local start too when CSRF checks are switched off', async () => {
        process.env['APP_ENV'] = 'local'
        process.env['APP_IS_PRODUCTION'] = 'false'
        process.env['CSRF_ENFORCE'] = 'false'
        process.env['CSRF_STRICT_ORIGIN'] = 'false'
        const warnings = await run()
        expect(warnings).toContain(
            'CSRF_ENFORCE=false: CSRF protection is off, violations are only logged, not rejected',
        )
        expect(warnings).toContain(
            'CSRF_STRICT_ORIGIN=false: unsafe requests without Origin and Referer are not rejected',
        )
    })

    it('warns about an empty explicit list outside production even with a fallback', async () => {
        delete process.env['CSRF_ALLOWED_ORIGINS']
        process.env['APP_ENV'] = 'local'
        process.env['APP_URL'] = 'http://localhost:5173'
        expect(await run()).toContain(
            'CSRF_ALLOWED_ORIGINS is empty: CSRF origin checks fall back to APP_URL/FRONTEND_URL (http://localhost:5173)',
        )
    })

    it('warns when neither the list nor the fallback gives an origin', async () => {
        delete process.env['CSRF_ALLOWED_ORIGINS']
        delete process.env['APP_URL']
        delete process.env['FRONTEND_URL']
        process.env['APP_ENV'] = 'local'
        expect(await run()).toContain(
            'CSRF_ALLOWED_ORIGINS is empty and APP_URL/FRONTEND_URL give no origin: CSRF origin checks accept any well-formed origin',
        )
    })

    it('stays quiet with an allowlist and enforcement on', async () => {
        process.env['APP_ENV'] = 'local'
        delete process.env['CSRF_ENFORCE']
        expect((await run()).filter((message) => message.includes('CSRF'))).toEqual([])
    })
})

// The budget check is the config slot of the ai module.
describe.runIf(moduleInstalled('ai'))('the daily LLM token budget (feat-063, D2)', () => {
    it('refuses to start in a production-like environment with the budget switched off', async () => {
        process.env['APP_ENV'] = 'prod'
        process.env['AI_SUPPORT_DAILY_TOKEN_BUDGET'] = '0'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow('AI_SUPPORT_DAILY_TOKEN_BUDGET=0 switches the LLM budget off')
    })

    it('allows the budget to be off outside production', async () => {
        process.env['APP_ENV'] = 'local'
        process.env['AI_SUPPORT_DAILY_TOKEN_BUDGET'] = '0'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
    })

    it('starts in production with the default budget', async () => {
        process.env['APP_ENV'] = 'prod'
        process.env['SESSION_COOKIE_HOST_PREFIX'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        delete process.env['AUTH_SMS_PROVIDER']
        delete process.env['AI_SUPPORT_DAILY_TOKEN_BUDGET']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
    })
})

describe('getDatabaseSslWarning (feat-067)', () => {
    const load = async () => (await import('./validate-runtime-config.js')).getDatabaseSslWarning()

    it('warns in a production-like environment with an unencrypted connection', async () => {
        process.env['APP_ENV'] = 'prod'
        delete process.env['PGSQL_SSL']
        expect(await load()).toContain('PGSQL_SSL=false')
    })

    it.each(['true', 'require'])('is silent in production with PGSQL_SSL=%s', async (mode) => {
        process.env['APP_ENV'] = 'prod'
        process.env['PGSQL_SSL'] = mode
        expect(await load()).toBeNull()
    })

    it('is silent outside production, where a local database is normally unencrypted', async () => {
        process.env['APP_ENV'] = 'local'
        delete process.env['PGSQL_SSL']
        expect(await load()).toBeNull()
    })

    it('is logged at startup', async () => {
        process.env['APP_ENV'] = 'prod'
        process.env['SESSION_COOKIE_HOST_PREFIX'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        delete process.env['AUTH_SMS_PROVIDER']
        delete process.env['PGSQL_SSL']
        const { default: logger } = await import('#logger')
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')

        validateRuntimeConfig()

        expect(warn.mock.calls.flat().some((m) => String(m).includes('PGSQL_SSL=false'))).toBe(true)
    })
})

// The /doc/routes rule at start (docRoutesPolicy): the same table as the route registration in
// security-regressions.spec.ts. Other checks may stop a production-like case later; these
// cases only look at the DOC_PAGE one.
describe('the /doc/routes rule at start', () => {
    it.each(DOC_ROUTES_CASES)('$name → $expected', async (testCase) => {
        applyDocRoutesEnv(testCase)
        const { default: logger } = await import('#logger')
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')

        let error: unknown = null
        try {
            validateRuntimeConfig()
        } catch (err: unknown) {
            error = err
        }
        const docPageError = /DOC_PAGE=true is not allowed in .*remove DOC_PAGE/.exec(String(error))
        const enabledWarnings = warn.mock.calls
            .flat()
            .filter((message) => String(message).startsWith('/doc/routes is enabled'))

        expect(docPageError !== null).toBe(testCase.expected === 'refuse')
        expect(enabledWarnings).toHaveLength(testCase.expected === 'enabled' ? 1 : 0)
    })

    it('the warning names where the route map is served', async () => {
        applyDocRoutesEnv(DOC_ROUTES_CASES[0]!)
        process.env['HOST'] = '0.0.0.0'
        process.env['PORT'] = '3100'
        process.env['API_PATH_PREFIX'] = 'internal/v1'
        const { default: logger } = await import('#logger')
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        validateRuntimeConfig()
        expect(warn).toHaveBeenCalledWith(
            expect.stringContaining('served at 0.0.0.0:3100/internal/v1/doc/routes'),
        )
    })
})

// feat-082 (N): booleans and integers of the .env are read by one contract
// (documentation/backend/configuration.md): true|1|yes|on / false|0|no|off, any case; decimal
// integers in range; blank is the default; anything else stops the start and names the variable.
describe('env parsing contract', () => {
    const booleans = [
        'APP_IS_PRODUCTION',
        'SERVE_STATIC',
        'DOC_PAGE',
        'AUTH_STRICT_REGISTRATION',
        'AUTH_PHONE_ENABLED',
        'AUTH_SMS_PROVIDER_ALLOW_FAKE',
        'SMTP_ENABLED',
        'SMTP_SECURE',
        'SMTP_REQUIRE_TLS',
        'SMTP_IGNORE_TLS',
        'ENABLED_CORS',
        'CREDENTIONALS_CORS',
        'TRUST_PROXY',
        'SESSION_COOKIE_HOST_PREFIX',
        'CSP_ENABLED',
        'CSP_REPORT_ONLY',
        'CSRF_ENFORCE',
        'CSRF_STRICT_ORIGIN',
        'CSRF_ALLOW_INSECURE',
        // Checked by the config slot of the ai module.
        ...(moduleInstalled('ai') ? ['AI_USAGE_STORE_PROMPTS'] : []),
        // Checked by the config slot of the sentry module.
        ...(moduleInstalled('sentry') ? ['SENTRY_ENABLED'] : []),
    ]
    const integers = [
        'PORT',
        'SMTP_PORT',
        'REDIS_PORT',
        'REDIS_COMMAND_TIMEOUT_MS',
        'AUTH_SMS_CHALLENGE_TTL_SECONDS',
        'AUTH_SMS_RESEND_COOLDOWN_SECONDS',
        'AUTH_SMS_MAX_INVALID_ATTEMPTS',
        'AUTH_SMS_MAX_SENDS_PER_IP_PER_HOUR',
        'AUTH_EMAIL_LINK_COOLDOWN_SECONDS',
        'AUTH_LOGIN_MAX_ATTEMPTS_PER_IP',
        // Checked by the config slots of the ai and support modules.
        ...(moduleInstalled('ai')
            ? ['AI_REQUEST_TIMEOUT_MS', 'PROMPT_CACHE_TTL_MS', 'AI_SUPPORT_DAILY_TOKEN_BUDGET']
            : []),
        ...(moduleInstalled('support') ? ['SUPPORT_EMBEDDING_BATCH_SIZE'] : []),
        'READINESS_CHECK_TIMEOUT_MS',
        'HTTP_GLOBAL_RATE_LIMIT_MAX',
        'WS_ROLE_RECHECK_INTERVAL_MS',
        'WS_SESSION_RECHECK_INTERVAL_MS',
        'WS_MAX_CONNECTIONS_PER_USER',
        'WS_MAX_CONNECTIONS_PER_IP',
        'SESSION_TOKEN_CHECK_TIMEOUT_MS',
    ]

    it.each(booleans)('%s=maybe stops the start and names the variable', async (name) => {
        process.env[name] = 'maybe'
        // an unknown flag is seen when the module is read, or by the validator
        const run = async (): Promise<void> => {
            const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
            validateRuntimeConfig()
        }
        await expect(run()).rejects.toThrow(new RegExp(`${name} must be one of true, 1, yes, on`))
    })

    it.each(integers)('%s=1e3 stops the start and names the variable', async (name) => {
        process.env[name] = '1e3'
        const run = async (): Promise<void> => {
            // websocket.ts throws when it is read, not through the validator
            await import('#config/websocket.js')
            const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
            validateRuntimeConfig()
        }
        await expect(run()).rejects.toThrow(new RegExp(`${name} must be an integer`))
    })

    it.each(['yes', 'YES', 'on', '1', 'True'])('AUTH_PHONE_ENABLED=%s is true', async (value) => {
        process.env['AUTH_PHONE_ENABLED'] = value
        const { authConfig } = await import('#config/auth.js')
        expect(authConfig.phonePasswordLogin).toBe(true)
        // No provider in this environment: sign-in by number only, no SMS.
        expect(authConfig.phoneSms).toBe(false)
        expect(authConfig.configError).toBeNull()
    })

    it.each(['no', 'NO', 'off', '0', 'False'])('AUTH_PHONE_ENABLED=%s is false', async (value) => {
        process.env['AUTH_PHONE_ENABLED'] = value
        const { authConfig } = await import('#config/auth.js')
        expect(authConfig.phonePasswordLogin).toBe(false)
        expect(authConfig.phoneSms).toBe(false)
    })

    it.each([['AUTH_STRICT_REGISTRATION'], ['AUTH_PHONE_ENABLED']])(
        'a blank %s is the default, not an error',
        async (name) => {
            process.env[name] = '  '
            const { authConfig } = await import('#config/auth.js')
            expect(authConfig.configError).toBeNull()
        },
    )

    it('a blank number is the default, and numbers are read as decimal', async () => {
        process.env['AUTH_SMS_RESEND_COOLDOWN_SECONDS'] = ''
        process.env['AUTH_SMS_MAX_INVALID_ATTEMPTS'] = ' 7 '
        const { authConfig } = await import('#config/auth.js')
        expect(authConfig.smsResendCooldownSeconds).toBe(60)
        expect(authConfig.smsMaxInvalidAttempts).toBe(7)
    })

    it.each(['-1', '0x10', '1.5', '+3', 'ten'])(
        'PORT=%s is refused instead of falling back to 3000 silently',
        async (value) => {
            process.env['PORT'] = value
            const { default: appConfig } = await import('#config/app.js')
            expect(appConfig.configError).toContain('PORT must be an integer from 1 to 65535')
        },
    )

    it('reports every unreadable variable of a module at once', async () => {
        process.env['AUTH_PHONE_ENABLED'] = 'maybe'
        process.env['AUTH_SMS_MAX_INVALID_ATTEMPTS'] = '1e3'
        const { authConfig } = await import('#config/auth.js')
        expect(authConfig.configError).toContain('AUTH_PHONE_ENABLED must be one of')
        expect(authConfig.configError).toContain('AUTH_SMS_MAX_INVALID_ATTEMPTS must be an integer')
    })
})

describe('APP_UNIX_PATH length (feat-112)', () => {
    it('accepts a path within the platform limit and no path at all', async () => {
        const { getUnixPathError } = await import('./validate-runtime-config.js')
        expect(getUnixPathError(undefined)).toBeNull()
        expect(getUnixPathError('/tmp/app.sock')).toBeNull()
        expect(getUnixPathError(`/${'x'.repeat(102)}`)).toBeNull()
    })

    it('refuses a path over the limit at startup, before uWS aborts on it', async () => {
        process.env['APP_UNIX_PATH'] = `/tmp/${'x'.repeat(200)}.sock`
        try {
            const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
            expect(() => {
                validateRuntimeConfig()
            }).toThrow(/Invalid app configuration: APP_UNIX_PATH is 210 bytes/)
        } finally {
            delete process.env['APP_UNIX_PATH']
        }
    })
})

describe('database and Sentry settings at startup (feat-113)', () => {
    // The check of the sentry module (its config slot).
    itWithModule('sentry')(
        'refuses an invalid SENTRY_TRACES_SAMPLE_RATE instead of warning and tracing nothing',
        async () => {
            process.env['SENTRY_TRACES_SAMPLE_RATE'] = '1.5'
            const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
            expect(() => {
                validateRuntimeConfig()
            }).toThrow(
                'Invalid Sentry configuration: SENTRY_TRACES_SAMPLE_RATE must be a number from 0 to 1, got "1.5"',
            )
        },
    )

    it('refuses an invalid DB_QUERY_TIMEOUT_MS', async () => {
        process.env['DB_QUERY_TIMEOUT_MS'] = '10s'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow('Invalid database configuration: DB_QUERY_TIMEOUT_MS must be an integer')
    })

    it('starts with a valid sample rate and query timeout', async () => {
        process.env['SENTRY_TRACES_SAMPLE_RATE'] = '0.2'
        process.env['DB_QUERY_TIMEOUT_MS'] = '5000'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
    })
})

describe('SMS code attempts (feat-121, M3)', () => {
    it('refuses AUTH_SMS_MAX_INVALID_ATTEMPTS=0: no code, the right one included, could pass', async () => {
        process.env['AUTH_SMS_MAX_INVALID_ATTEMPTS'] = '0'
        const { authConfig } = await import('#config/auth.js')
        expect(authConfig.configError).toContain(
            'AUTH_SMS_MAX_INVALID_ATTEMPTS must be an integer >= 1, got "0"',
        )
    })

    it('accepts 1', async () => {
        process.env['AUTH_SMS_MAX_INVALID_ATTEMPTS'] = '1'
        const { authConfig } = await import('#config/auth.js')
        expect(authConfig.smsMaxInvalidAttempts).toBe(1)
        expect(authConfig.configError).toBeNull()
    })
})

// feat-132 (P2): `10.0.0.0/` used to read as /0 and trust every client.
describe('TRUSTED_PROXY_CIDRS entries (feat-132)', () => {
    it.each(['10.0.0.0/', '10.0.0.0/.0', 'proxy.internal'])(
        'rejects %j at startup',
        async (entry) => {
            process.env['TRUST_PROXY'] = 'true'
            process.env['TRUSTED_PROXY_CIDRS'] = `127.0.0.1, ${entry}`
            const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
            expect(() => {
                validateRuntimeConfig()
            }).toThrow(/Invalid network configuration: TRUSTED_PROXY_CIDRS/)
        },
    )
})

describe('MFA encryption keys (feat-245 Р9)', () => {
    it('stops a production-like start without MFA_ENCRYPTION_KEYS', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        delete process.env['MFA_ENCRYPTION_KEYS']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(/Invalid MFA configuration: MFA_ENCRYPTION_KEYS is required/)
    })
})

describe('queue keys (feat-448)', () => {
    const sensitiveJob = { name: 'test.sensitive', sensitive: true, dedupeHmac: false }
    const hashingJob = { name: 'test.hashing', sensitive: false, dedupeHmac: true }

    it('stops a production-like start without QUEUE_PAYLOAD_KEYS or QUEUE_DEDUPE_KEY, and says how to get them', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        delete process.env['QUEUE_PAYLOAD_KEYS']
        delete process.env['QUEUE_DEDUPE_KEY']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(
            /Invalid queue configuration: QUEUE_PAYLOAD_KEYS is required in a production-like environment; QUEUE_DEDUPE_KEY is required.*make queue-keys ARGS=--write/,
        )
    })

    it('starts locally without the keys while no registered job needs them', async () => {
        delete process.env['QUEUE_PAYLOAD_KEYS']
        delete process.env['QUEUE_DEDUPE_KEY']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig({
                queueJobs: [{ name: 'test.plain', sensitive: false, dedupeHmac: false }],
            })
        }).not.toThrow()
    })

    it.each([
        ['true', 'with the worker'],
        ['false', 'without the worker'],
    ])(
        'refuses a sensitive job without QUEUE_PAYLOAD_KEYS (QUEUE_ENABLED=%s, %s)',
        async (enabled) => {
            process.env['QUEUE_ENABLED'] = enabled
            delete process.env['QUEUE_PAYLOAD_KEYS']
            const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
            expect(() => {
                validateRuntimeConfig({ queueJobs: [sensitiveJob] })
            }).toThrow(
                /QUEUE_PAYLOAD_KEYS is required: the queue job "test.sensitive" is sensitive; generate them with `make queue-keys ARGS=--write`/,
            )
        },
    )

    it('refuses a job hashing its dedupe key without QUEUE_DEDUPE_KEY', async () => {
        process.env['QUEUE_ENABLED'] = 'false'
        delete process.env['QUEUE_DEDUPE_KEY']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig({ queueJobs: [hashingJob] })
        }).toThrow(/QUEUE_DEDUPE_KEY is required: the queue job "test.hashing" hashes/)
    })

    it.each([
        ['QUEUE_PAYLOAD_KEYS', 'k1:short', /QUEUE_PAYLOAD_KEYS: the key "k1" must be 32 bytes/],
        ['QUEUE_PAYLOAD_KEYS', 'nokeyid', /QUEUE_PAYLOAD_KEYS: every entry is <keyId>:<base64>/],
        ['QUEUE_DEDUPE_KEY', 'c2hvcnQ=', /QUEUE_DEDUPE_KEY must be 32 bytes in base64/],
        ['QUEUE_CONCURRENCY', '0', /QUEUE_CONCURRENCY must be an integer from 1 to 5/],
        ['QUEUE_CONCURRENCY', '6', /QUEUE_CONCURRENCY must be an integer from 1 to 5/],
        ['SHUTDOWN_HTTP_DRAIN_MS', '-1', /SHUTDOWN_HTTP_DRAIN_MS must be an integer/],
    ])('refuses %s=%s', async (name, value, message) => {
        process.env[name] = value
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(message)
    })
})

describe('WebAuthn relying party (feat-246 Р6)', () => {
    it('stops a production-like start without WEBAUTHN_RP_ID', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        delete process.env['WEBAUTHN_RP_ID']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(/Invalid WebAuthn configuration: WEBAUTHN_RP_ID is required/)
    })
})

describe('MFA_STAFF_FACTOR=passkey (feat-248 Р10, Д11)', () => {
    it('starts with a usable relying party', async () => {
        process.env['MFA_STAFF_FACTOR'] = 'passkey'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).not.toThrow()
    })

    it('stops when the relying party has a configuration error', async () => {
        process.env['MFA_STAFF_FACTOR'] = 'passkey'
        process.env['WEBAUTHN_ORIGINS'] = 'https://elsewhere.test'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(/Invalid MFA configuration: MFA_STAFF_FACTOR=passkey requires a usable WebAuthn/)
    })

    it('stops a production-like start without WEBAUTHN_RP_ID', async () => {
        process.env['APP_IS_PRODUCTION'] = 'true'
        process.env['APP_URL'] = 'https://app.example.com'
        process.env['MFA_STAFF_FACTOR'] = 'passkey'
        delete process.env['WEBAUTHN_RP_ID']
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(/MFA_STAFF_FACTOR=passkey requires a usable WebAuthn/)
    })

    it('refuses a relying party without an RP ID or origins; any needs none', async () => {
        const { getStaffPasskeyModeError } = await import('./validate-runtime-config.js')
        const usable = { rpId: 'app.test', origins: ['https://app.test'], configError: null }
        expect(getStaffPasskeyModeError('passkey', usable)).toBeNull()
        expect(getStaffPasskeyModeError('passkey', { ...usable, rpId: '' })).toMatch(/WebAuthn/)
        expect(getStaffPasskeyModeError('passkey', { ...usable, origins: [] })).toMatch(/WebAuthn/)
        expect(getStaffPasskeyModeError('passkey', { ...usable, configError: 'broken' })).toMatch(
            /WebAuthn/,
        )
        expect(getStaffPasskeyModeError('any', { ...usable, rpId: '' })).toBeNull()
    })

    it('refuses an unknown mode', async () => {
        process.env['MFA_STAFF_FACTOR'] = 'totp'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(/MFA_STAFF_FACTOR must be "any" or "passkey"/)
    })
})

// Every problem of every group and module in one run, not the first one only.
describe('validateRuntimeConfig reports all problems together', () => {
    it('lists the problems of several groups in one error', async () => {
        process.env['PORT'] = ''
        process.env['S3_BUCKET'] = 'uploads'
        process.env['SMTP_USER'] = 'mailer'
        process.env['LOG_LEVEL'] = 'loud'
        const { validateRuntimeConfig, RuntimeConfigError } =
            await import('./validate-runtime-config.js')
        let thrown: unknown
        try {
            validateRuntimeConfig()
        } catch (error: unknown) {
            thrown = error
        }
        expect(thrown).toBeInstanceOf(RuntimeConfigError)
        const { problems, message } = thrown as InstanceType<typeof RuntimeConfigError>
        expect(problems).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/^Invalid app configuration: PORT is empty/),
                expect.stringMatching(
                    /^Invalid mail configuration: SMTP login is partly configured/,
                ),
                expect.stringMatching(/^Invalid S3 configuration: S3 storage is partly configured/),
                expect.stringMatching(/^Invalid logging configuration: LOG_LEVEL must be one of/),
            ]),
        )
        expect(message).toMatch(
            new RegExp(`^Invalid configuration, ${String(problems.length)} problems:\n- `),
        )
    })

    it('keeps the message of a single problem as it is', async () => {
        process.env['LOG_LEVEL'] = 'loud'
        const { validateRuntimeConfig } = await import('./validate-runtime-config.js')
        expect(() => {
            validateRuntimeConfig()
        }).toThrow(/^Invalid logging configuration: LOG_LEVEL must be one of/)
    })

    it('runs every module check of the tree and collects their problems', async () => {
        const { collectRuntimeConfigProblems } = await import('./validate-runtime-config.js')
        const problems = collectRuntimeConfigProblems({
            moduleChecks: [() => ['first module'], () => [], () => ['second module']],
        })
        expect(problems).toEqual(['first module', 'second module'])
    })

    // A module out of the profile has no check in MODULE_CONFIG_CHECKS: its variables, even
    // partly filled, are not checked.
    it('does not check the variables of a module that is not in the tree', async () => {
        process.env['VAPID_PUBLIC_KEY'] = 'pub'
        delete process.env['VAPID_PRIVATE_KEY']
        process.env['GOOGLE_CLIENT_ID'] = 'id'
        const { collectRuntimeConfigProblems } = await import('./validate-runtime-config.js')
        expect(collectRuntimeConfigProblems({ moduleChecks: [] })).toEqual([])
    })

    itWithModule('push')('checks the VAPID group when the push module is in the tree', async () => {
        process.env['VAPID_PUBLIC_KEY'] = 'pub'
        delete process.env['VAPID_PRIVATE_KEY']
        const { collectRuntimeConfigProblems } = await import('./validate-runtime-config.js')
        expect(collectRuntimeConfigProblems()).toEqual([
            expect.stringMatching(
                /^Invalid push configuration: VAPID is partly configured: VAPID_PUBLIC_KEY is set, missing VAPID_PRIVATE_KEY/,
            ),
        ])
    })

    itWithModule('oauth')(
        'checks the OAuth providers when the oauth module is in the tree',
        async () => {
            process.env['GOOGLE_CLIENT_ID'] = 'id'
            const { collectRuntimeConfigProblems } = await import('./validate-runtime-config.js')
            expect(collectRuntimeConfigProblems()).toEqual([
                expect.stringMatching(
                    /^Invalid OAuth configuration: OAuth provider google is partly configured: GOOGLE_CLIENT_ID is set, missing GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI/,
                ),
            ])
        },
    )
})
