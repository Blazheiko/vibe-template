import { env } from 'node:process'

// Single source of PostgreSQL settings for the app, db:create and drizzle-kit.
// Imported by drizzle.config.ts too, so keep it free of path aliases and app imports.

export interface DatabaseConfig {
    client: string
    host: string
    port: number
    user: string
    password: string
    database: string
    /** Encryption of the connection, see `PGSQL_SSL` and `toPgSsl`. */
    ssl: PgSslMode
}

/** `false`: no TLS; `true`: TLS, the server certificate is verified; `require`: TLS without verification. */
export const PGSQL_SSL_MODES = ['false', 'true', 'require'] as const
export type PgSslMode = (typeof PGSQL_SSL_MODES)[number]

export const DATABASE_DEFAULTS = Object.freeze({
    client: 'pg',
    host: '127.0.0.1',
    port: 5432,
    user: 'postgres',
    password: '',
    database: 'vibe_template',
    ssl: 'false',
} satisfies DatabaseConfig)

/**
 * The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts), declared by the
 * template coverage test: this file stays free of imports. The connection itself has no
 * sensible empty value: `PGSQL_HOST=` is refused, an absent one is 127.0.0.1.
 */
export const DATABASE_ENV_SPEC = Object.freeze({
    DB_CONNECTION: 'default',
    PGSQL_HOST: 'error',
    PGSQL_PORT: 'error',
    PGSQL_USER: 'error',
    // Empty: no password (the default). Only whitespace is refused (readPassword); any other
    // value is kept untrimmed.
    PGSQL_PASSWORD: 'default',
    PGSQL_DB_NAME: 'error',
    PGSQL_SSL: 'default',
} as const)

type Source = Record<string, string | undefined>

const FIELD = {
    DB_CONNECTION: 'client',
    PGSQL_HOST: 'host',
    PGSQL_PORT: 'port',
    PGSQL_USER: 'user',
    PGSQL_PASSWORD: 'password',
    PGSQL_DB_NAME: 'database',
    PGSQL_SSL: 'ssl',
} as const satisfies Record<keyof typeof DATABASE_ENV_SPEC, keyof DatabaseConfig>

/** The trimmed value, `undefined` when missing or blank; a blank `error` variable is a problem. */
const read = (
    source: Source,
    name: keyof typeof DATABASE_ENV_SPEC,
    problems: string[],
): string | undefined => {
    const raw = source[name]
    if (raw === undefined) return undefined
    const value = raw.trim()
    if (value !== '') return value
    if (DATABASE_ENV_SPEC[name] === 'error') {
        const fallback = String(DATABASE_DEFAULTS[FIELD[name]])
        problems.push(
            `${name} is empty: set a value or remove the line to use the default ${fallback}`,
        )
    }
    return undefined
}

/** The problem of a PGSQL_PASSWORD of only whitespace; scripts/template-add.mjs says the same. */
export const PGSQL_PASSWORD_BLANK_ERROR =
    'PGSQL_PASSWORD is only whitespace: remove the line for no password, or set the real password'

/**
 * The password as written: a secret is never trimmed, so spaces around it are part of it. Missing
 * or empty: no password (the `default` semantics of `DATABASE_ENV_SPEC`). Only whitespace is a
 * problem: docker-compose.yml and scripts/template-add.mjs pass the raw value, so neither reading
 * of it could be relied on to match the server.
 */
const readPassword = (source: Source, problems: string[]): string => {
    const raw = source['PGSQL_PASSWORD']
    if (raw === undefined || raw === '') return DATABASE_DEFAULTS.password
    if (raw.trim() === '') problems.push(PGSQL_PASSWORD_BLANK_ERROR)
    return raw
}

// Decimal digits only (the integer contract of documentation/backend/configuration.md); no import
// of the shared reader here, this file is loaded by drizzle-kit without path aliases.
const parsePort = (raw: string | undefined, problems: string[]): number => {
    if (raw === undefined) return DATABASE_DEFAULTS.port
    const port = /^\d+$/.test(raw) ? Number(raw) : Number.NaN
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        problems.push(`PGSQL_PORT must be an integer from 1 to 65535, got "${raw}"`)
        return DATABASE_DEFAULTS.port
    }
    return port
}

const parseSsl = (raw: string | undefined, problems: string[]): PgSslMode => {
    if (raw === undefined) return DATABASE_DEFAULTS.ssl
    const mode = raw.toLowerCase()
    if ((PGSQL_SSL_MODES as readonly string[]).includes(mode)) return mode as PgSslMode
    // A typo must not silently fall back to an unencrypted connection.
    problems.push(`PGSQL_SSL must be one of ${PGSQL_SSL_MODES.join(', ')}, got "${raw}"`)
    return DATABASE_DEFAULTS.ssl
}

/** The driver option (`pg`'s `ssl`, drizzle-kit's `ssl`) for a mode. */
export const toPgSsl = (mode: PgSslMode): boolean | { rejectUnauthorized: boolean } => {
    if (mode === 'false') return false
    // `require` is libpq's sslmode=require: encrypted, but the certificate is not checked.
    if (mode === 'require') return { rejectUnauthorized: false }
    return true
}

/** The settings and every problem found in them (`null` when none). */
export function readDatabaseConfig(source: Source = env): {
    config: DatabaseConfig
    error: string | null
} {
    const problems: string[] = []
    const config = Object.freeze({
        client: read(source, 'DB_CONNECTION', problems) ?? DATABASE_DEFAULTS.client,
        host: read(source, 'PGSQL_HOST', problems) ?? DATABASE_DEFAULTS.host,
        port: parsePort(read(source, 'PGSQL_PORT', problems), problems),
        user: read(source, 'PGSQL_USER', problems) ?? DATABASE_DEFAULTS.user,
        password: readPassword(source, problems),
        database: read(source, 'PGSQL_DB_NAME', problems) ?? DATABASE_DEFAULTS.database,
        ssl: parseSsl(read(source, 'PGSQL_SSL', problems), problems),
    })
    return { config, error: problems.length > 0 ? problems.join('; ') : null }
}

/** The settings, or a throw with every problem at once: never a default in place of a bad value. */
export const resolveDatabaseConfig = (source: Source = env): DatabaseConfig => {
    const { config, error } = readDatabaseConfig(source)
    if (error !== null) throw new Error(`Invalid database configuration: ${error}`)
    return config
}

// Throws at import: every pool (database/pool-options.ts) reads this, in the server and in the
// CLI scripts that never run validateRuntimeConfig, so a typo in PGSQL_SSL can never become an
// unencrypted connection, nor PGSQL_HOST= a connection to 127.0.0.1.
export default resolveDatabaseConfig()
