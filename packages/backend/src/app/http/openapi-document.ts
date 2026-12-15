import { readFileSync } from 'node:fs'

import { CanonicalErrorResponseSchema } from 'shared/responses'

import appConfig from '#config/app.js'
import csrfConfig from '#config/csrf.js'
import sessionConfig from '#config/session.js'
import { buildOpenApiDocument, type OpenApiDocument } from '#vendor/routing/openapi.js'
import { serializeRoutesDoc } from '#vendor/routing/serialize-routes.js'
import httpRoutes from '#app/http/http-routes.js'
import wsRoutes from '#app/http/ws-routes.js'
import { appMiddlewares } from '#app/http/kernel.js'

// The OpenAPI document of the application: the routes doc of its route table and kernel (what
// `/doc/routes` serves), with the wire names of the session cookie and the CSRF header from the
// configuration and the canonical error envelope of shared/responses.

function packageVersion(): string {
    // src/app/http and dist/app/http are both three levels below the package.
    const manifest: unknown = JSON.parse(
        readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    )
    const version =
        typeof manifest === 'object' && manifest !== null && 'version' in manifest
            ? manifest.version
            : undefined
    return typeof version === 'string' ? version : '0.0.0'
}

/** The error envelope as a Schema Object (without the dialect, which the document sets). */
function errorSchema(): Record<string, unknown> {
    const { $schema: _dialect, ...schema } = CanonicalErrorResponseSchema.toJsonSchema() as Record<
        string,
        unknown
    >
    return schema
}

/** What csrf_guard and session_web ask beyond the cookie and the header (csrf-guard.ts). */
export const SECURITY_DESCRIPTIONS = {
    sessionCookie:
        'The session cookie the server sets on any answer of a route behind session_web ' +
        '(anonymous or signed in); GET /main/init gives a new client its session and CSRF ' +
        'token, in its 401 too.',
    csrfToken:
        'The CSRF token of the session (csrfToken in the answers of session routes), on ' +
        'unsafe methods. The same check refuses a cross-site Sec-Fetch-Site and, with ' +
        'CSRF_STRICT_ORIGIN (the default), a request whose Origin or Referer is missing or ' +
        'not an allowed origin: a browser sends them, another client sends Origin itself.',
} as const

export function appOpenApiDocument(): OpenApiDocument {
    const doc = serializeRoutesDoc(httpRoutes, wsRoutes, appConfig.pathPrefix, appMiddlewares)
    return buildOpenApiDocument(doc, {
        info: { title: appConfig.appName, version: packageVersion() },
        security: {
            sessionCookie: sessionConfig.cookieName,
            csrfHeader: csrfConfig.headerName,
            descriptions: SECURITY_DESCRIPTIONS,
        },
        errorSchema: errorSchema(),
    })
}
