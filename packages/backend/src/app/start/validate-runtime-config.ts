import loggingConfig from '#config/logging.js'
import responseValidationConfig from '#config/response-validation.js'
import healthConfig from '#config/health.js'
import appConfig from '#config/app.js'
import databaseConfig, { databaseConfigError } from '#config/database.js'
import databasePoolConfig from '#config/database-pool.js'
import diskConfig from '#config/disk.js'
import turnConfig from '#config/turn.js'
import { authConfig } from '#config/auth.js'
import mfaConfig from '#config/mfa.js'
import webauthnConfig from '#config/webauthn.js'
import mailConfig from '#config/mail.js'
import corsConfig from '#config/cors.js'
import cspConfig from '#config/csp.js'
import csrfConfig from '#config/csrf.js'
import { networkConfig } from '#config/network.js'
import rateLimitConfig from '#config/rate-limit.js'
import redisConfig from '#config/redis.js'
import { throttlePolicyConfigError } from '#config/throttle-policies.js'
import sessionConfig from '#config/session.js'
import schedulerConfig from '#config/scheduler.js'
import authTokenCleanupConfig from '#config/auth-token-cleanup.js'
import auditEventsRetentionConfig from '#config/audit-events-retention.js'
import notificationsRetentionConfig from '#config/notifications-retention.js'
import queueConfig from '#config/queue.js'
import shutdownConfig from '#config/shutdown.js'
import { getQueueKeysError, type QueueJobKeyNeeds } from '#app/queue/queue-config-check.js'
import logger from '#logger'
import type { StaffFactorMode } from 'shared/mfa'
import { nonEmpty } from '#vendor/utils/env/non-empty.js'
import { NO_SMS_PROVIDER, SMS_PROVIDER_NAMES } from '#app/shared/auth/sms-providers.js'
import { docRoutesPolicy, docRoutesRefusalMessage } from '#vendor/routing/doc-routes-policy.js'
// @module-imports
import { aiModuleConfigCheck } from '#app/modules/ai/config.js'
import { supportModuleConfigCheck } from '#app/modules/support/config.js'
import { pushModuleConfigCheck } from '#app/modules/push/config.js'
import { sentryModuleConfigCheck } from '#app/modules/sentry/config.js'
import { oauthModuleConfigCheck } from '#app/modules/oauth/config.js'

/** The startup check of a module's own configuration: every problem it finds. */
export type ModuleConfigCheck = () => readonly string[]

/**
 * The checks of the modules in this tree. A module out of the profile has no entry, so its
 * variables are not checked at all.
 */
export const MODULE_CONFIG_CHECKS: readonly ModuleConfigCheck[] = [
    // @module-slot config
    aiModuleConfigCheck,
    supportModuleConfigCheck,
    pushModuleConfigCheck,
    sentryModuleConfigCheck,
    oauthModuleConfigCheck,
]

/** Per-IP limits are only as good as the client IP: warn when it is the proxy's. */
export function getProxyWarning(): string | null {
    if (!appConfig.isProductionLike) return null
    // On a unix socket the peer has no address; only the explicit flag makes the proxy's
    // headers the client IP.
    if (appConfig.unixPath !== undefined) {
        return networkConfig.trustUnixSocketProxy
            ? null
            : 'APP_UNIX_PATH without TRUST_UNIX_SOCKET_PROXY=true: every client is "unknown" and shares one rate-limit budget'
    }
    if (!networkConfig.trustProxy) {
        return 'TRUST_PROXY=false: behind a reverse proxy every client shares the proxy IP and one rate-limit budget'
    }
    if (networkConfig.trustedProxyCidrs.length === 0) {
        return 'TRUST_PROXY=true but TRUSTED_PROXY_CIDRS is empty: no proxy is trusted, so behind a proxy every client shares one rate-limit budget'
    }
    return null
}

/** A production-like environment should not talk to its database in the clear. */
export function getDatabaseSslWarning(): string | null {
    if (!appConfig.isProductionLike || databaseConfig.ssl !== 'false') return null
    return 'PGSQL_SSL=false: the connection to PostgreSQL is not encrypted; use PGSQL_SSL=true (verified) or require unless the database is reachable only over a trusted private network'
}

// sockaddr_un.sun_path holds 104 bytes on macOS and the BSDs, 108 on Linux, the
// terminating NUL included. uWS does not report a longer APP_UNIX_PATH: the process aborts in
// native code with no log line, so it is refused here, before listen_unix.
const UNIX_PATH_MAX_BYTES = process.platform === 'linux' ? 107 : 103

export function getUnixPathError(unixPath: string | undefined = appConfig.unixPath): string | null {
    if (unixPath === undefined) return null
    const bytes = Buffer.byteLength(unixPath, 'utf8')
    if (bytes <= UNIX_PATH_MAX_BYTES) return null
    return `APP_UNIX_PATH is ${String(bytes)} bytes; a unix socket path can have at most ${String(UNIX_PATH_MAX_BYTES)} on this platform`
}

/**
 * MFA_STAFF_FACTOR=passkey without a usable relying party would lock every
 * staff member out of staff access, so it is refused at start.
 */
export function getStaffPasskeyModeError(
    mode: StaffFactorMode = mfaConfig.staffFactor,
    webauthn: {
        rpId: string
        origins: readonly string[]
        configError: string | null
    } = webauthnConfig,
): string | null {
    if (mode !== 'passkey') return null
    if (webauthn.configError !== null || webauthn.rpId === '' || webauthn.origins.length === 0) {
        return 'MFA_STAFF_FACTOR=passkey requires a usable WebAuthn configuration (WEBAUTHN_RP_ID and WEBAUTHN_ORIGINS)'
    }
    return null
}

export interface RuntimeConfigInputs {
    /**
     * The registered queue job types, by what their keys need (`sensitive`, `dedupeHmac`): the
     * caller passes the registry (src/index.ts), so this module does not load the job graph. None
     * → the queue keys are required in a production-like environment only.
     */
    queueJobs?: readonly QueueJobKeyNeeds[]
    /** The module checks to run; `MODULE_CONFIG_CHECKS` by default. */
    moduleChecks?: readonly ModuleConfigCheck[]
}

/** Every configuration problem at once: the message lists them, one per line. */
export class RuntimeConfigError extends Error {
    constructor(readonly problems: readonly string[]) {
        super(
            problems.length === 1
                ? (problems[0] ?? '')
                : `Invalid configuration, ${String(problems.length)} problems:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
        )
        this.name = 'RuntimeConfigError'
    }
}

/**
 * Every problem of the configuration, of every group and module, in one list (empty when the
 * server may start). Warnings are logged on the way.
 */
export function collectRuntimeConfigProblems(inputs: RuntimeConfigInputs = {}): string[] {
    const problems: string[] = []
    const refuse = (problem: string | null): void => {
        if (problem !== null) problems.push(problem)
    }

    const unixPathError = getUnixPathError()
    if (unixPathError !== null) refuse(`Invalid app configuration: ${unixPathError}`)

    // The variables of each config module, read by one contract
    const unreadable: [string, string | null][] = [
        ['app', appConfig.configError],
        ['auth', authConfig.configError],
        ['mail', mailConfig.configError],
        ['CORS', corsConfig.configError],
        ['database', databaseConfigError],
        ['database', databasePoolConfig.configError],
        ['S3', diskConfig.configError],
        ['TURN', turnConfig.configError],
        ['network', networkConfig.configError],
        ['session', sessionConfig.configError],
        ['scheduler', schedulerConfig.configError],
        ['auth token cleanup', authTokenCleanupConfig.configError],
        ['audit events retention', auditEventsRetentionConfig.configError],
        ['notifications retention', notificationsRetentionConfig.configError],
        ['queue', queueConfig.configError],
        ['shutdown', shutdownConfig.configError],
        ['CSP', cspConfig.configError],
        ['rate limit', rateLimitConfig.configError],
        ['Redis', redisConfig.configError],
        ['readiness', healthConfig.configError],
        ['logging', loggingConfig.configError],
        ['response validation', responseValidationConfig.configError],
        ['throttle policy', throttlePolicyConfigError],
        ['CSRF', csrfConfig.configError],
        // A production-like environment refuses to start without the keys.
        ['MFA', mfaConfig.configError],
        // A passkey is bound to its RP ID for good; production names it explicitly.
        ['WebAuthn', webauthnConfig.configError],
    ]
    for (const [area, problem] of unreadable) {
        if (problem !== null) refuse(`Invalid ${area} configuration: ${problem}`)
    }

    // The route map: refused where it may not be served, and loud where it is.
    const docRoutes = docRoutesPolicy(appConfig.env, appConfig)
    if (docRoutes === 'refuse') {
        refuse(`Invalid app configuration: ${docRoutesRefusalMessage(appConfig.env, appConfig)}`)
    }
    if (docRoutes === 'enabled') {
        logger.warn(
            `/doc/routes is enabled (DOC_PAGE=true, APP_ENV=${appConfig.env ?? ''}): the route map is served at ${appConfig.unixPath ?? `${appConfig.host}:${String(appConfig.port)}`}/${appConfig.pathPrefix}/doc/routes; set DOC_PAGE=false unless the API playground needs it`,
        )
    }

    // The checks of each module's own configuration.
    for (const check of inputs.moduleChecks ?? MODULE_CONFIG_CHECKS) {
        problems.push(...check())
    }

    for (const warning of csrfConfig.warnings) {
        logger.warn(warning)
    }

    const proxyWarning = getProxyWarning()
    if (proxyWarning !== null) {
        logger.warn(proxyWarning)
    }

    const databaseSslWarning = getDatabaseSslWarning()
    if (databaseSslWarning !== null) {
        logger.warn(databaseSslWarning)
    }

    // `.env.example` used to ship SESSION_COOKIE_HOST_PREFIX=false, and a copy of it
    // with APP_IS_PRODUCTION=true started with a plain `uapi` cookie, which a sibling
    // subdomain can overwrite (Domain=<parent>). Production-like means the prefix, always.
    if (appConfig.isProductionLike) {
        if (!sessionConfig.useHostPrefix) {
            refuse(
                'SESSION_COOKIE_HOST_PREFIX=false is forbidden in production-like environments: ' +
                    'remove the variable (the __Host- prefix is then on) and serve the app over https',
            )
        }
        if (!sessionConfig.cookie.secure) {
            refuse(
                'The session cookie must be served with Secure=true in production-like environments',
            )
        }
    }

    if (sessionConfig.useHostPrefix) {
        if (!sessionConfig.cookie.secure) {
            refuse(
                'SESSION_COOKIE_HOST_PREFIX=true requires the session cookie to be served with Secure=true',
            )
        }
        if (!appConfig.url.startsWith('https://')) {
            refuse('SESSION_COOKIE_HOST_PREFIX=true requires APP_URL to use https://')
        }
    }

    // A misspelt provider is refused here, not turned into "no SMS" in silence.
    if (authConfig.smsProviderName === null && authConfig.smsProvider !== NO_SMS_PROVIDER) {
        refuse(
            `AUTH_SMS_PROVIDER=${authConfig.smsProvider} is not a known provider: ${[...SMS_PROVIDER_NAMES, NO_SMS_PROVIDER].join(', ')}`,
        )
    }

    if (authConfig.phonePasswordLogin && !authConfig.phoneSms) {
        logger.warn(
            'AUTH_PHONE_ENABLED=true but AUTH_SMS_PROVIDER is unsupported: phone sign-in by password only; no SMS: phone registration, linking and reset are off',
        )
    }

    // SMS codes are hashed at rest: the key is needed only where codes are sent.
    if (authConfig.phoneSms) {
        const otpHashSecret = nonEmpty(authConfig.otpHmacKey?.trim()) ?? appConfig.key?.trim() ?? ''

        if (otpHashSecret === '') {
            refuse('Phone authentication requires AUTH_OTP_HMAC_KEY or APP_KEY for OTP hashing')
        } else if (otpHashSecret.length < 32) {
            refuse(
                'Phone authentication requires AUTH_OTP_HMAC_KEY or APP_KEY to be at least 32 characters long',
            )
        }
    }

    if (mfaConfig.encryptionKeysDerived) {
        logger.warn(
            'MFA_ENCRYPTION_KEYS is not set: the TOTP secrets are encrypted with a key derived from APP_KEY (development only)',
        )
    }

    // The keys of the queue: needed by enqueue, so whether or not this process runs the worker.
    const queueKeysError = getQueueKeysError(
        queueConfig,
        inputs.queueJobs ?? [],
        appConfig.isProductionLike,
    )
    if (queueKeysError !== null) refuse(`Invalid queue configuration: ${queueKeysError}`)

    const staffPasskeyModeError = getStaffPasskeyModeError()
    if (staffPasskeyModeError !== null)
        refuse(`Invalid MFA configuration: ${staffPasskeyModeError}`)

    if (authConfig.smsProviderName === 'fake') {
        if (!authConfig.allowFakeSmsProvider) {
            refuse('AUTH_SMS_PROVIDER=fake requires AUTH_SMS_PROVIDER_ALLOW_FAKE=true')
        }
        if (appConfig.isProductionLike) {
            refuse('AUTH_SMS_PROVIDER=fake is forbidden in production-like environments')
        }
        if (!authConfig.fakeSmsCodeExplicitlySet) {
            refuse(
                'AUTH_FAKE_SMS_CODE must be explicitly set when AUTH_SMS_PROVIDER=fake is enabled',
            )
        }
    }

    return problems
}

/** Stops the start with every configuration problem at once (RuntimeConfigError). */
export function validateRuntimeConfig(inputs: RuntimeConfigInputs = {}): void {
    const problems = collectRuntimeConfigProblems(inputs)
    if (problems.length > 0) throw new RuntimeConfigError(problems)
}
