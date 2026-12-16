import loggingConfig from '#config/logging.js'
import responseValidationConfig from '#config/response-validation.js'
import healthConfig from '#config/health.js'
import appConfig from '#config/app.js'
import databaseConfig from '#config/database.js'
import databasePoolConfig from '#config/database-pool.js'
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
}

export function validateRuntimeConfig(inputs: RuntimeConfigInputs = {}): void {
    const unixPathError = getUnixPathError()
    if (unixPathError !== null) throw new Error(`Invalid app configuration: ${unixPathError}`)

    // Booleans and integers of the .env, read by one contract
    const unreadable: [string, string | null][] = [
        ['app', appConfig.configError],
        ['auth', authConfig.configError],
        ['mail', mailConfig.configError],
        ['CORS', corsConfig.configError],
        ['database', databasePoolConfig.configError],
        ['network', networkConfig.configError],
        ['session', sessionConfig.configError],
        ['scheduler', schedulerConfig.configError],
        ['auth token cleanup', authTokenCleanupConfig.configError],
        ['audit events retention', auditEventsRetentionConfig.configError],
        ['notifications retention', notificationsRetentionConfig.configError],
        ['queue', queueConfig.configError],
        ['shutdown', shutdownConfig.configError],
    ]
    for (const [area, problem] of unreadable) {
        if (problem !== null) throw new Error(`Invalid ${area} configuration: ${problem}`)
    }

    // The route map: refused where it may not be served, and loud where it is.
    const docRoutes = docRoutesPolicy(appConfig.env, appConfig)
    if (docRoutes === 'refuse') {
        throw new Error(
            `Invalid app configuration: ${docRoutesRefusalMessage(appConfig.env, appConfig)}`,
        )
    }
    if (docRoutes === 'enabled') {
        logger.warn(
            `/doc/routes is enabled (DOC_PAGE=true, APP_ENV=${appConfig.env ?? ''}): the route map is served at ${appConfig.unixPath ?? `${appConfig.host}:${String(appConfig.port)}`}/${appConfig.pathPrefix}/doc/routes; set DOC_PAGE=false unless the API playground needs it`,
        )
    }

    if (cspConfig.configError !== null) {
        throw new Error(`Invalid CSP configuration: ${cspConfig.configError}`)
    }

    if (rateLimitConfig.configError !== null) {
        throw new Error(`Invalid rate limit configuration: ${rateLimitConfig.configError}`)
    }

    if (redisConfig.configError !== null) {
        throw new Error(`Invalid Redis configuration: ${redisConfig.configError}`)
    }

    // The checks of each module's own configuration.
    // @module-slot config
    aiModuleConfigCheck()
    supportModuleConfigCheck()
    pushModuleConfigCheck()
    sentryModuleConfigCheck()

    if (healthConfig.configError !== null) {
        throw new Error(`Invalid readiness configuration: ${healthConfig.configError}`)
    }

    if (loggingConfig.configError !== null) {
        throw new Error(`Invalid logging configuration: ${loggingConfig.configError}`)
    }

    if (responseValidationConfig.configError !== null) {
        throw new Error(
            `Invalid response validation configuration: ${responseValidationConfig.configError}`,
        )
    }

    if (throttlePolicyConfigError !== null) {
        throw new Error(`Invalid throttle policy configuration: ${throttlePolicyConfigError}`)
    }

    if (csrfConfig.configError !== null) {
        throw new Error(`Invalid CSRF configuration: ${csrfConfig.configError}`)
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
            throw new Error(
                'SESSION_COOKIE_HOST_PREFIX=false is forbidden in production-like environments: ' +
                    'remove the variable (the __Host- prefix is then on) and serve the app over https',
            )
        }
        if (!sessionConfig.cookie.secure) {
            throw new Error(
                'The session cookie must be served with Secure=true in production-like environments',
            )
        }
    }

    if (sessionConfig.useHostPrefix) {
        if (!sessionConfig.cookie.secure) {
            throw new Error(
                'SESSION_COOKIE_HOST_PREFIX=true requires the session cookie to be served with Secure=true',
            )
        }
        if (!appConfig.url.startsWith('https://')) {
            throw new Error('SESSION_COOKIE_HOST_PREFIX=true requires APP_URL to use https://')
        }
    }

    // A misspelt provider is refused here, not turned into "no SMS" in silence.
    if (authConfig.smsProviderName === null && authConfig.smsProvider !== NO_SMS_PROVIDER) {
        throw new Error(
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
            throw new Error(
                'Phone authentication requires AUTH_OTP_HMAC_KEY or APP_KEY for OTP hashing',
            )
        }

        if (otpHashSecret.length < 32) {
            throw new Error(
                'Phone authentication requires AUTH_OTP_HMAC_KEY or APP_KEY to be at least 32 characters long',
            )
        }
    }

    // A production-like environment refuses to start without the keys.
    if (mfaConfig.configError !== null) {
        throw new Error(`Invalid MFA configuration: ${mfaConfig.configError}`)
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
    if (queueKeysError !== null) {
        throw new Error(`Invalid queue configuration: ${queueKeysError}`)
    }

    const staffPasskeyModeError = getStaffPasskeyModeError()
    if (staffPasskeyModeError !== null) {
        throw new Error(`Invalid MFA configuration: ${staffPasskeyModeError}`)
    }

    // A passkey is bound to its RP ID for good; production names it explicitly.
    if (webauthnConfig.configError !== null) {
        throw new Error(`Invalid WebAuthn configuration: ${webauthnConfig.configError}`)
    }

    if (authConfig.smsProviderName !== 'fake') {
        return
    }

    if (!authConfig.allowFakeSmsProvider) {
        throw new Error('AUTH_SMS_PROVIDER=fake requires AUTH_SMS_PROVIDER_ALLOW_FAKE=true')
    }

    if (appConfig.isProductionLike) {
        throw new Error('AUTH_SMS_PROVIDER=fake is forbidden in production-like environments')
    }

    if (!authConfig.fakeSmsCodeExplicitlySet) {
        throw new Error(
            'AUTH_FAKE_SMS_CODE must be explicitly set when AUTH_SMS_PROVIDER=fake is enabled',
        )
    }
}
