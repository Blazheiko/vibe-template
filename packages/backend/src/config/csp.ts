import { env } from 'node:process'
import appConfig from '#config/app.js'
import { appWsUrl } from '#config/ws-url.js'
import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'
import {
    buildCspValue,
    buildDocumentDirectives,
    originOf,
    parseOrigin,
    parseOriginList,
    parseReportUri,
} from '#vendor/utils/network/csp.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts). The origins are
// derived from APP_URL and DOMAIN when empty; an empty extra list adds nothing.
export const CSP_ENV_SPEC = declareEnv({
    CSP_ENABLED: 'default',
    CSP_REPORT_ONLY: 'default',
    CSP_REPORT_URI: 'disable',
    CSP_API_ORIGIN: 'default',
    CSP_WS_ORIGIN: 'default',
    CSP_SENTRY_ORIGIN: 'disable',
    CSP_EXTRA_CONNECT_SRC: 'disable',
    CSP_EXTRA_IMG_SRC: 'disable',
})

const reader = createEnvReader(env, CSP_ENV_SPEC)

const blankToNull = (value: string | undefined): string | null => {
    const trimmed = value?.trim() ?? ''
    return trimmed === '' ? null : trimmed
}

const buildDocumentPolicy = (): string => {
    const apiOverride = reader.optional('CSP_API_ORIGIN') ?? null
    const wsOverride = reader.optional('CSP_WS_ORIGIN') ?? null
    const sentryOrigin = reader.optional('CSP_SENTRY_ORIGIN') ?? null
    const reportUri = reader.optional('CSP_REPORT_URI') ?? null
    const cdnUrl = blankToNull(appConfig.cdnUrl)

    return buildCspValue(
        buildDocumentDirectives({
            isProduction: appConfig.isProductionLike,
            // Must match the frontend's VITE_BASE_URL; same-origin is already covered by 'self'.
            apiOrigin:
                apiOverride !== null
                    ? parseOrigin(apiOverride, ['http'], 'CSP_API_ORIGIN')
                    : appConfig.url !== ''
                      ? originOf(appConfig.url, ['http'], 'APP_URL')
                      : null,
            // The exact endpoint the API hands to clients, so CSP and the real WS address cannot diverge.
            wsOrigin:
                wsOverride !== null
                    ? parseOrigin(wsOverride, ['ws'], 'CSP_WS_ORIGIN')
                    : originOf(appWsUrl(), ['ws'], 'WS URL (DOMAIN / API_PATH_PREFIX)'),
            sentryOrigin:
                sentryOrigin !== null
                    ? parseOrigin(sentryOrigin, ['http'], 'CSP_SENTRY_ORIGIN')
                    : null,
            // Media URLs reach the browser as CDN_URL + key (`cdnUrl` of the init answer,
            // app/features/main/main-service.ts).
            mediaOrigin: cdnUrl !== null ? originOf(cdnUrl, ['http'], 'CDN_URL') : null,
            extraConnectSrc: parseOriginList(
                reader.optional('CSP_EXTRA_CONNECT_SRC'),
                ['http', 'ws'],
                'CSP_EXTRA_CONNECT_SRC',
            ),
            extraImgSrc: parseOriginList(
                reader.optional('CSP_EXTRA_IMG_SRC'),
                ['http'],
                'CSP_EXTRA_IMG_SRC',
            ),
            reportUri: reportUri !== null ? parseReportUri(reportUri, 'CSP_REPORT_URI') : null,
        }),
    )
}

// Invalid values must not crash at import time: the error is reported by
// validateRuntimeConfig() on startup, and CSP stays disabled meanwhile.
let documentPolicy = ''
let configError: string | null = null
try {
    documentPolicy = buildDocumentPolicy()
} catch (err: unknown) {
    configError = err instanceof Error ? err.message : String(err)
}

const enabled = reader.bool('CSP_ENABLED', true)
const reportOnly = reader.bool('CSP_REPORT_ONLY', false)
const problems = [configError, reader.error].filter((error) => error !== null)

export default Object.freeze({
    enabled: enabled && problems.length === 0,
    reportOnly,
    documentPolicy,
    configError: problems.length > 0 ? problems.join('; ') : null,
})
