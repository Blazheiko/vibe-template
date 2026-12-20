import { env } from 'node:process'
import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'
import { normalizeApiPrefix } from 'shared/api-prefix'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts). The addresses
// the server listens on and is reached at have no sensible empty value: `PORT=` is refused, an
// absent PORT is 3000.
export const APP_ENV_SPEC = declareEnv({
    APP_NAME: 'default',
    // Empty: no installation secret; what needs it (phone OTP hashing, the dev MFA key) is off or
    // refused by its own check.
    APP_KEY: 'disable',
    APP_ENV: 'error',
    NODE_ENV: 'default',
    APP_IS_PRODUCTION: 'default',
    APP_URL: 'error',
    // Empty: APP_URL.
    FRONTEND_URL: 'default',
    CDN_URL: 'disable',
    DOMAIN: 'error',
    HOST: 'error',
    PORT: 'error',
    API_PATH_PREFIX: 'default',
    // Empty: listen on HOST:PORT.
    APP_UNIX_PATH: 'disable',
    SERVE_STATIC: 'default',
    DOC_PAGE: 'default',
    STATIC_MAX_MEMORY_FILE_SIZE: 'default',
    STATIC_MAX_MEMORY_TOTAL: 'default',
    APP_MAX_BODY_SIZE: 'default',
    APP_MAX_JSON_BODY_SIZE: 'default',
    APP_DEFAULT_JSON_BODY_SIZE: 'default',
    APP_MAX_MULTIPART_BODY_SIZE: 'default',
    APP_MAX_OCTET_BODY_SIZE: 'default',
    APP_MAX_INFLIGHT_BODY_BYTES: 'default',
    APP_MAX_INFLIGHT_BODY_BYTES_PER_IP: 'default',
})

const reader = createEnvReader(env, APP_ENV_SPEC)

function stripTrailingSlash(value: string): string {
    return value.endsWith('/') ? value.slice(0, -1) : value
}

function normalizeEnvName(value: string | undefined): string {
    return (value ?? '').trim().toLowerCase()
}

// A size in bytes: a positive safe integer written in digits only; anything else is a config error.
const size = (name: string, fallback: number): number => reader.int(name, fallback, { min: 1 })

// The same, but `0` is a value of its own: it switches the limit off.
const sizeOrOff = (name: string, fallback: number): number => reader.int(name, fallback, { min: 0 })

const rawAppEnv = reader.optional('APP_ENV', 'the name of the environment (local, production…)')
const normalizedRuntimeEnv = normalizeEnvName(rawAppEnv ?? reader.optional('NODE_ENV'))
const namesProduction = normalizedRuntimeEnv === 'production' || normalizedRuntimeEnv === 'prod'

// The one production-mode switch of the process: APP_IS_PRODUCTION, else the name in APP_ENV
// (NODE_ENV when APP_ENV is unset). Everything that depends on the mode reads `isProductionLike`,
// never the raw names.
const isProductionLike = reader.bool('APP_IS_PRODUCTION', namesProduction)

// A production name with the flag off would run a production deployment with local cookies,
// debug errors and an open CSRF fallback. A local run of a production build says so with
// APP_ENV=local (APP_IS_PRODUCTION=false then agrees); the reverse, APP_IS_PRODUCTION=true under
// another name such as staging, is allowed.
const productionModeConflict =
    namesProduction && !isProductionLike
        ? `APP_IS_PRODUCTION=false contradicts ${rawAppEnv === undefined ? 'NODE_ENV' : 'APP_ENV'}=${normalizedRuntimeEnv}: set APP_ENV=local for a local run of a production build, or drop APP_IS_PRODUCTION`
        : null

function joinProblems(problems: readonly (string | null)[]): string | null {
    const found = problems.filter((problem): problem is string => problem !== null)
    return found.length === 0 ? null : found.join('; ')
}

const appUrl = stripTrailingSlash(reader.string('APP_URL', '', 'the public URL of the API'))

const config = Object.freeze({
    appName: reader.string('APP_NAME', 'uwebsockets-api'),
    key: reader.optional('APP_KEY'),
    env: rawAppEnv,
    runtimeEnvName: normalizedRuntimeEnv,
    isProductionLike,
    // Cookies are Secure unless the process is explicitly local and not production-like: the name
    // of the environment is free text, the flag is the policy. Without APP_ENV they are Secure.
    secureCookies: isProductionLike || rawAppEnv !== 'local',
    url: appUrl,
    frontendUrl: stripTrailingSlash(reader.string('FRONTEND_URL', appUrl)),
    cdnUrl: reader.string('CDN_URL', ''),
    domain: reader.string('DOMAIN', '127.0.0.1', 'the public host[:port] of the API'),
    host: reader.string('HOST', '0.0.0.0', 'the address to listen on'),
    port: reader.int('PORT', 3000, { min: 1, max: 65535 }),
    // The same rule as the frontend (shared/api-prefix): ``, `/` → `api`; no root-level API.
    pathPrefix: normalizeApiPrefix(reader.optional('API_PATH_PREFIX')),
    // `APP_UNIX_PATH=` from .env.example must mean "listen on HOST:PORT", not listen_unix('')
    unixPath: reader.optional('APP_UNIX_PATH'),
    // Boolean values:
    // SERVE_STATIC=true, SERVE_STATIC=1, SERVE_STATIC=yes, SERVE_STATIC=on
    serveStatic: reader.bool('SERVE_STATIC', false),
    // DOC_PAGE=false, DOC_PAGE=0, DOC_PAGE=no, DOC_PAGE=off or unset
    docPage: reader.bool('DOC_PAGE', false),
    characters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
    reasonableCookieLimit: 10000, // Reasonable limit for cookie value
    reasonableCookieKeyLimit: 255, // Reasonable limit for cookie key length
    maxUrlLength: 2048, // Reasonable limit for url length
    accessTokenLength: 16, // Reasonable limit for access token length
    // Static files: kept in RAM up to these sizes, the rest is streamed from disk.
    staticMaxMemoryFileSize: size('STATIC_MAX_MEMORY_FILE_SIZE', 1_048_576),
    staticMaxMemoryTotal: size('STATIC_MAX_MEMORY_TOTAL', 67_108_864),
    maxBodySize: size('APP_MAX_BODY_SIZE', 2_097_152),
    maxJsonBodySize: size('APP_MAX_JSON_BODY_SIZE', 2_097_152),
    // The JSON limit of a route that sets none of its own (100 KB). A route raises
    // it with `maxBodySize`, up to maxJsonBodySize.
    defaultJsonBodySize: size('APP_DEFAULT_JSON_BODY_SIZE', 102_400),
    maxMultipartBodySize: size('APP_MAX_MULTIPART_BODY_SIZE', 52_428_800),
    maxOctetStreamBodySize: size('APP_MAX_OCTET_BODY_SIZE', 52_428_800),
    // Bytes of request bodies buffered at once, in total and per client address.
    // 0 switches a limit off. The per-address limit must cover the largest body a route takes.
    maxInFlightBodyBytes: sizeOrOff('APP_MAX_INFLIGHT_BODY_BYTES', 268_435_456),
    maxInFlightBodyBytesPerIp: sizeOrOff('APP_MAX_INFLIGHT_BODY_BYTES_PER_IP', 67_108_864),
    /** Every unreadable or wrongly empty variable above, or `null`. */
    configError: joinProblems([reader.error, productionModeConflict]),
})
export default config
