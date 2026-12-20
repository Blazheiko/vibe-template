import { env } from 'node:process'

import appConfig from '#config/app.js'
import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts).
export const SENTRY_ENV_SPEC = declareEnv({
    // Empty: no reporting.
    SENTRY_DSN: 'disable',
    SENTRY_ENABLED: 'default',
    // Empty: APP_ENV.
    SENTRY_ENVIRONMENT: 'default',
    SENTRY_RELEASE: 'disable',
    SENTRY_TRACES_SAMPLE_RATE: 'default',
})

const reader = createEnvReader(env, SENTRY_ENV_SPEC)

// A typo here stops the startup instead of silently disabling tracing.
export function parseTraceSampleRate(value: string | undefined): {
    value: number
    error: string | null
} {
    if (value === undefined || value.trim() === '') return { value: 0, error: null }

    const text = value.trim()
    // A plain decimal: not '1e-1', '0x1', 'Infinity' (Number() takes all of them)
    const sampleRate = /^\d+(\.\d+)?$|^\.\d+$/.test(text) ? Number(text) : Number.NaN
    if (!Number.isFinite(sampleRate) || sampleRate < 0 || sampleRate > 1) {
        return {
            value: 0,
            error: `SENTRY_TRACES_SAMPLE_RATE must be a number from 0 to 1, got "${value}"`,
        }
    }
    return { value: sampleRate, error: null }
}

const dsn = reader.optional('SENTRY_DSN')

const sampleRate = parseTraceSampleRate(reader.optional('SENTRY_TRACES_SAMPLE_RATE'))
reader.report(sampleRate.error)
const enabled = reader.bool('SENTRY_ENABLED', true) && dsn !== undefined

const config = Object.freeze({
    dsn,
    enabled,
    environment: reader.optional('SENTRY_ENVIRONMENT') ?? appConfig.env,
    release: reader.optional('SENTRY_RELEASE'),
    tracesSampleRate: sampleRate.value,
    configError: reader.error,
})

export default config
