import { env } from 'node:process'
import { nonEmpty } from '#vendor/utils/env/non-empty.js'
import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { normalizeApiPrefix } from 'shared/api-prefix'

const reader = createEnvReader()

function stripTrailingSlash(value: string): string {
    return value.endsWith('/') ? value.slice(0, -1) : value
}

function normalizeUrl(url: string | undefined): string {
    if (url === undefined) return ''
    return stripTrailingSlash(url)
}

function normalizeEnvName(value: string | undefined): string {
    return (value ?? '').trim().toLowerCase()
}

// Parse size in bytes: a positive safe integer written in digits only.
// Anything else ("Infinity", "1.5", "1e6", "0x10", "0") falls back to the default.
function parseSize(value: string | undefined, defaultValue: number): number {
    if (value === undefined) return defaultValue
    const trimmed = value.trim()
    if (!/^\d+$/.test(trimmed)) return defaultValue
    const size = Number(trimmed)
    if (!Number.isSafeInteger(size) || size <= 0) return defaultValue
    return size
}

// The same, but `0` is a value of its own: it switches the limit off.
function parseSizeOrOff(value: string | undefined, defaultValue: number): number {
    return value !== undefined && /^0+$/.test(value.trim()) ? 0 : parseSize(value, defaultValue)
}

const normalizedRuntimeEnv = normalizeEnvName(env['APP_ENV'] ?? env['NODE_ENV'])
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
        ? `APP_IS_PRODUCTION=false contradicts ${env['APP_ENV'] === undefined ? 'NODE_ENV' : 'APP_ENV'}=${normalizedRuntimeEnv}: set APP_ENV=local for a local run of a production build, or drop APP_IS_PRODUCTION`
        : null

function joinProblems(problems: readonly (string | null)[]): string | null {
    const found = problems.filter((problem): problem is string => problem !== null)
    return found.length === 0 ? null : found.join('; ')
}

const config = Object.freeze({
    appName: env['APP_NAME'] ?? 'uwebsockets-api',
    key: env['APP_KEY'],
    env: env['APP_ENV'],
    runtimeEnvName: normalizedRuntimeEnv,
    isProductionLike,
    // Cookies are Secure unless the process is explicitly local and not production-like: the name
    // of the environment is free text, the flag is the policy. Without APP_ENV they are Secure.
    secureCookies: isProductionLike || env['APP_ENV'] !== 'local',
    url: normalizeUrl(env['APP_URL']),
    frontendUrl: normalizeUrl(env['FRONTEND_URL'] ?? env['APP_URL']),
    cdnUrl: env['CDN_URL'] ?? '',
    domain: env['DOMAIN'] ?? '127.0.0.1',
    host: env['HOST'] ?? '0.0.0.0',
    port: reader.int('PORT', 3000, { min: 1, max: 65535 }),
    // The same rule as the frontend (shared/api-prefix): ``, `/` → `api`; no root-level API.
    pathPrefix: normalizeApiPrefix(env['API_PATH_PREFIX']),
    // `APP_UNIX_PATH=` from .env.example must mean "listen on HOST:PORT", not listen_unix('')
    unixPath: nonEmpty(env['APP_UNIX_PATH']),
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
    staticMaxMemoryFileSize: parseSize(env['STATIC_MAX_MEMORY_FILE_SIZE'], 1_048_576),
    staticMaxMemoryTotal: parseSize(env['STATIC_MAX_MEMORY_TOTAL'], 67_108_864),
    maxBodySize: parseSize(env['APP_MAX_BODY_SIZE'], 2_097_152),
    maxJsonBodySize: parseSize(env['APP_MAX_JSON_BODY_SIZE'], 2_097_152),
    // The JSON limit of a route that sets none of its own (100 KB). A route raises
    // it with `maxBodySize`, up to maxJsonBodySize.
    defaultJsonBodySize: parseSize(env['APP_DEFAULT_JSON_BODY_SIZE'], 102_400),
    maxMultipartBodySize: parseSize(env['APP_MAX_MULTIPART_BODY_SIZE'], 52_428_800),
    maxOctetStreamBodySize: parseSize(env['APP_MAX_OCTET_BODY_SIZE'], 52_428_800),
    // Bytes of request bodies buffered at once, in total and per client address.
    // 0 switches a limit off. The per-address limit must cover the largest body a route takes.
    maxInFlightBodyBytes: parseSizeOrOff(env['APP_MAX_INFLIGHT_BODY_BYTES'], 268_435_456),
    maxInFlightBodyBytesPerIp: parseSizeOrOff(
        env['APP_MAX_INFLIGHT_BODY_BYTES_PER_IP'],
        67_108_864,
    ),
    /** Every unreadable flag or number among the variables above, or `null`. */
    configError: joinProblems([reader.error, productionModeConflict]),
})
export default config
