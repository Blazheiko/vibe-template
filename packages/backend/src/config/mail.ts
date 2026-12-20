import { env } from 'node:process'

import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv, isBlank } from '#vendor/utils/env/env-semantics.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts).
export const MAIL_ENV_SPEC = declareEnv({
    SMTP_ENABLED: 'default',
    SMTP_HOST: 'disable',
    SMTP_PORT: 'default',
    SMTP_SECURE: 'default',
    SMTP_REQUIRE_TLS: 'default',
    SMTP_IGNORE_TLS: 'default',
    // Empty, both: no SMTP login.
    SMTP_USER: 'disable',
    SMTP_PASSWORD: 'disable',
    SMTP_FROM_EMAIL: 'disable',
    // Empty: the bare address.
    SMTP_FROM_NAME: 'default',
    SMTP_REPLY_TO: 'disable',
})

export interface MailConfig {
    enabled: boolean
    host: string
    port: number
    secure: boolean
    requireTls: boolean
    ignoreTls: boolean
    user: string
    password: string
    fromEmail: string
    fromName: string
    replyTo: string
    /** Every unreadable or incomplete SMTP_* setting, or `null`; `validateRuntimeConfig` reports it. */
    configError: string | null
}

export function readMailConfig(source: NodeJS.ProcessEnv = env): MailConfig {
    const reader = createEnvReader(source, MAIL_ENV_SPEC)
    const enabled = reader.bool('SMTP_ENABLED', false)
    // The server and the sender work only together, and so do the login and its password.
    reader.group('SMTP', ['SMTP_HOST', 'SMTP_FROM_EMAIL'])
    reader.group('SMTP login', ['SMTP_USER', 'SMTP_PASSWORD'])
    // A partly filled group is reported above; this is the switch on with nothing behind it.
    if (enabled && isBlank(source['SMTP_HOST']) && isBlank(source['SMTP_FROM_EMAIL'])) {
        reader.report('SMTP_ENABLED=true needs SMTP_HOST and SMTP_FROM_EMAIL')
    }
    return {
        enabled,
        host: reader.string('SMTP_HOST', ''),
        port: reader.int('SMTP_PORT', 587, { min: 1, max: 65535 }),
        secure: reader.bool('SMTP_SECURE', false),
        requireTls: reader.bool('SMTP_REQUIRE_TLS', true),
        ignoreTls: reader.bool('SMTP_IGNORE_TLS', false),
        user: reader.string('SMTP_USER', ''),
        password: reader.string('SMTP_PASSWORD', ''),
        fromEmail: reader.string('SMTP_FROM_EMAIL', ''),
        fromName: reader.string('SMTP_FROM_NAME', ''),
        replyTo: reader.string('SMTP_REPLY_TO', ''),
        configError: reader.error,
    }
}

const mailConfig: Readonly<MailConfig> = Object.freeze(readMailConfig())

export default mailConfig
