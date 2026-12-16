import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Result } from 'better-result'

import type { HttpContext } from '#vendor/types/types.js'
import { exchange, getFreePort, type RawResponse } from '../../test-support/raw-http.js'
import { schemaValidator } from '../../test-support/openapi-validate.js'

// The OpenAPI document matches the routes, not only the OpenAPI schema: for each example the
// request is built from the document alone (path, path parameters, body, cookie and header of
// its security), sent to a real uWebSockets.js server with the application's real routes and
// kernel (session_web, csrf_guard, auth_guard from the groups), and the answer is checked
// against what the document describes for its status. The examples: a path parameter
// (notifications/:id/read), the multipart avatar upload, the middlewares a route inherits from
// its group, and one route answering several of its listed statuses. Only the session store and
// the services behind the controllers are stubbed.

const PORT = await getFreePort()
const SIGNED_IN_COOKIE = 'signed-in-cookie'
const ANONYMOUS_COOKIE = 'anonymous-cookie'
const CSRF_TOKEN = 'c'.repeat(40)

vi.mock('#config/app.js', async (importOriginal) => {
    const actual = await importOriginal<{ default: Record<string, unknown> }>()
    return {
        default: {
            ...actual.default,
            host: '127.0.0.1',
            port: PORT,
            serveStatic: false,
            unixPath: undefined,
            pathPrefix: 'api',
        },
    }
})
vi.mock('#config/csrf.js', async (importOriginal) => {
    const actual = await importOriginal<{ default: Record<string, unknown> }>()
    return { ...actual, default: { ...actual.default, enforce: true } }
})
// The session store: a fixed signed-in session (user 7) or an anonymous one, each with the
// CSRF token; no cookie gives no session.
vi.mock('#vendor/utils/session/session-handler.js', () => ({
    wsSessionHandler: vi.fn(async () => ({ kind: 'ok' })),
    sessionHandler: vi.fn(async (context: HttpContext, cookie: string | undefined) => {
        const signedIn = cookie?.startsWith(SIGNED_IN_COOKIE) === true
        Object.assign(context, {
            auth: {
                check: () => signedIn,
                getUserId: () => (signedIn ? '7' : null),
                getPresentedUserToken: () => undefined,
            },
            session: {
                sessionInfo:
                    cookie === undefined
                        ? null
                        : { data: { csrfToken: CSRF_TOKEN, auth: undefined } },
            },
        })
    }),
}))
// The server reads the body of the avatar upload only for a well-signed cookie: the
// signed-in test cookie counts as one.
vi.mock('#vendor/utils/session/signed-in-cookie.js', () => ({
    isSignedInSessionCookie: (cookie: string | undefined) =>
        cookie?.startsWith(SIGNED_IN_COOKIE) === true,
}))
vi.mock('#database/db.js', () => ({ db: {}, pool: {} }))
vi.mock('#database/redis.js', () => ({ default: {}, redisHealth: {}, withRedis: vi.fn() }))
const { uploadAvatar, markRead } = vi.hoisted(() => ({
    uploadAvatar: vi.fn(),
    markRead: vi.fn(),
}))
vi.mock('#app/features/avatar/avatar-service.js', () => ({ avatarService: { uploadAvatar } }))
vi.mock('#app/features/notifications/notification-center-service.js', () => ({
    notificationCenterService: { markRead },
}))
vi.stubEnv('APP_KEY', 'a'.repeat(32))

const server = await import('#vendor/start/server.js')
const { createWsRoutesByUrl, routesHandler } = await import('#vendor/start/router.js')
const { serializeRoutesDoc } = await import('#vendor/routing/serialize-routes.js')
const { buildOpenApiDocument } = await import('#vendor/routing/openapi.js')
const { appMiddlewares } = await import('./kernel.js')
const { avatarRoutes } = await import('#app/features/avatar/routes.js')
const { notificationRoutes } = await import('#app/features/notifications/routes.js')
const { CanonicalErrorResponseSchema } = await import('shared/responses')
const { default: sessionConfig } = await import('#config/session.js')
const { default: csrfConfig } = await import('#config/csrf.js')
const { SECURITY_DESCRIPTIONS } = await import('./openapi-document.js')

type OpenApiDocument = ReturnType<typeof buildOpenApiDocument>
type Operation = NonNullable<OpenApiDocument['paths'][string]['post']>

const httpRoutes = [avatarRoutes, notificationRoutes]
// The document of exactly the routes the server serves, built as `pnpm openapi` builds it.
const document: OpenApiDocument = buildOpenApiDocument(
    serializeRoutesDoc(httpRoutes, [], 'api', appMiddlewares),
    {
        info: { title: 'conformance', version: '0' },
        security: {
            sessionCookie: sessionConfig.cookieName,
            csrfHeader: csrfConfig.headerName,
            descriptions: SECURITY_DESCRIPTIONS,
        },
        errorSchema: CanonicalErrorResponseSchema.toJsonSchema() as Record<string, unknown>,
    },
)
const documentRecord = document as unknown as Record<string, unknown>

function operationAt(path: string, method: 'get' | 'post'): Operation {
    const operation = document.paths[path]?.[method]
    if (operation === undefined) throw new Error(`no ${method} ${path} in the document`)
    return operation
}

interface Credentials {
    /** The cookie value for the `sessionCookie` scheme. */
    readonly cookie?: string
    /** The token for the `csrfToken` scheme. */
    readonly csrf?: string
}

/**
 * What a browser sends with every unsafe request, and the description of the CSRF scheme asks
 * of another client: an Origin the CSRF check allows.
 */
const ORIGIN = csrfConfig.effectiveAllowedOrigins[0] ?? 'http://localhost:5173'

/** The headers the security of an operation asks for, from its schemes in the document. */
function securityHeaders(operation: Operation, credentials: Credentials): string[] {
    const schemes = Object.keys(operation.security[0] ?? {})
    const headers: string[] = [`Origin: ${ORIGIN}`]
    for (const id of schemes) {
        const scheme =
            document.components.securitySchemes[
                id as keyof OpenApiDocument['components']['securitySchemes']
            ]
        if (scheme.in === 'cookie' && credentials.cookie !== undefined) {
            headers.push(`Cookie: ${scheme.name}=${credentials.cookie}`)
        }
        if (scheme.in === 'header' && credentials.csrf !== undefined) {
            headers.push(`${scheme.name}: ${credentials.csrf}`)
        }
    }
    return headers
}

/** The path with each `{name}` the document declares replaced by its value. */
function fillPath(path: string, operation: Operation, values: Record<string, string>): string {
    for (const parameter of operation.parameters ?? []) {
        if (parameter.in !== 'path') continue
        const value = values[parameter.name]
        if (value === undefined) throw new Error(`no value for path parameter ${parameter.name}`)
        path = path.replace(`{${parameter.name}}`, encodeURIComponent(value))
    }
    return path
}

const BOUNDARY = '----openapi-conformance'

/**
 * The body the document describes: a JSON object of the required properties of the schema
 * (with `{}` for an empty form), or a multipart body with one small part per binary property.
 */
function bodyFor(operation: Operation): { contentType: string; bytes: Buffer } | null {
    const content = operation.requestBody?.content
    if (content === undefined) return null
    const multipart = content['multipart/form-data']?.schema
    if (multipart !== undefined && typeof multipart === 'object') {
        const properties = (multipart['properties'] ?? {}) as Record<
            string,
            Record<string, unknown>
        >
        const parts = Object.entries(properties)
            .filter(([, schema]) => schema['contentMediaType'] !== undefined)
            .map(
                ([name]) =>
                    `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"; filename="a.png"\r\n` +
                    'Content-Type: image/png\r\n\r\npng-bytes\r\n',
            )
        return {
            contentType: `multipart/form-data; boundary=${BOUNDARY}`,
            bytes: Buffer.from(`${parts.join('')}--${BOUNDARY}--\r\n`),
        }
    }
    if (content['application/json'] !== undefined) {
        return { contentType: 'application/json', bytes: Buffer.from('{}') }
    }
    return null
}

interface Answer {
    status: number
    body: unknown
    raw: RawResponse
}

async function send(
    method: 'GET' | 'POST',
    path: string,
    headers: string[],
    body: { contentType: string; bytes: Buffer } | null,
): Promise<Answer> {
    const head = [
        `${method} ${path} HTTP/1.1`,
        'Host: 127.0.0.1',
        ...headers,
        ...(body !== null
            ? [`Content-Type: ${body.contentType}`, `Content-Length: ${String(body.bytes.length)}`]
            : []),
    ].join('\r\n')
    const raw = await exchange(PORT, (socket) => {
        socket.write(
            Buffer.concat([Buffer.from(`${head}\r\n\r\n`), body?.bytes ?? Buffer.alloc(0)]),
        )
    })
    const status = Number(raw.statusLine.split(' ')[1])
    return { status, body: JSON.parse(raw.body) as unknown, raw }
}

/** The answer has a status the operation lists, and its body matches the schema of that status. */
function expectDescribed(operation: Operation, answer: Answer): void {
    const response = operation.responses[String(answer.status)]
    expect(response, `status ${String(answer.status)} is listed`).toBeDefined()
    const schema = response?.content?.['application/json']?.schema
    expect(schemaValidator(documentRecord, schema)(answer.body)).toEqual([])
}

beforeAll(async () => {
    uploadAvatar.mockResolvedValue(
        Result.ok({ user: { id: '7', name: 'Ann', email: 'ann@example.test', avatar: 'a.png' } }),
    )
    markRead.mockResolvedValue(Result.ok({ link: '/inbox', unreadCount: 2 }))
    await server.initServer({
        httpRoutes: routesHandler(httpRoutes),
        wsRoutesByUrl: createWsRoutesByUrl(routesHandler([])),
        sourceHttpRoutes: httpRoutes,
        sourceWsRoutes: [],
        middlewares: appMiddlewares,
    })
})

afterAll(async () => {
    await server.stopServer('test')
})

const signedIn: Credentials = { cookie: SIGNED_IN_COOKIE, csrf: CSRF_TOKEN }

describe('OpenAPI conformance: requests from the document through the real routes', () => {
    it('path parameter: notifications/{id}/read reaches the handler with the id, 200 as described', async () => {
        const path = '/api/notifications/{id}/read'
        const operation = operationAt(path, 'post')
        expect(operation.parameters).toContainEqual(
            expect.objectContaining({ name: 'id', in: 'path', required: true }),
        )

        const answer = await send(
            'POST',
            fillPath(path, operation, { id: '42' }),
            securityHeaders(operation, signedIn),
            bodyFor(operation),
        )

        expect(answer.status).toBe(200)
        expectDescribed(operation, answer)
        expect(markRead).toHaveBeenCalledWith(7n, 42n)
    })

    it('path parameter: a value the core refuses is a listed 400', async () => {
        const path = '/api/notifications/{id}/read'
        const operation = operationAt(path, 'post')

        const answer = await send(
            'POST',
            fillPath(path, operation, { id: 'a b' }),
            securityHeaders(operation, signedIn),
            bodyFor(operation),
        )

        expect(answer.status).toBe(400)
        expectDescribed(operation, answer)
    })

    it('multipart: the avatar upload built from the document delivers its file, 200 as described', async () => {
        const operation = operationAt('/api/avatar/upload', 'post')
        const body = bodyFor(operation)
        expect(body?.contentType).toMatch(/^multipart\/form-data/)

        const answer = await send(
            'POST',
            '/api/avatar/upload',
            securityHeaders(operation, signedIn),
            body,
        )

        expect(answer.status).toBe(200)
        expectDescribed(operation, answer)
        const [userId, file] = uploadAvatar.mock.lastCall ?? []
        expect(userId).toBe(7n)
        expect(file).toMatchObject({ filename: 'a.png' })
    })

    it('group middlewares: the security the avatar route inherits is what the server enforces', async () => {
        const operation = operationAt('/api/avatar/upload', 'post')
        // The route names no middleware itself: session_web, csrf_guard and auth_guard come
        // from its group, and the document requires the cookie and the token for them.
        const routeDoc = serializeRoutesDoc([avatarRoutes], [], 'api', appMiddlewares)
        const group = routeDoc.httpRoutes[0]
        expect(group !== undefined && 'group' in group ? group.middlewares : []).toEqual([
            'session_web',
            'csrf_guard',
            'auth_guard',
        ])
        expect(operation['x-middlewares']).toEqual(['session_web', 'csrf_guard', 'auth_guard'])
        expect(operation.security).toEqual([{ sessionCookie: [], csrfToken: [] }])

        // Without the CSRF header: csrf_guard refuses, a listed 403.
        const withoutToken = await send(
            'POST',
            '/api/notifications/42/read',
            securityHeaders(operationAt('/api/notifications/{id}/read', 'post'), {
                cookie: SIGNED_IN_COOKIE,
            }),
            bodyFor(operationAt('/api/notifications/{id}/read', 'post')),
        )
        expect(withoutToken.status).toBe(403)
        expectDescribed(operationAt('/api/notifications/{id}/read', 'post'), withoutToken)

        // An anonymous session with its token: auth_guard refuses, a listed 401.
        const anonymous = await send(
            'POST',
            '/api/notifications/42/read',
            securityHeaders(operationAt('/api/notifications/{id}/read', 'post'), {
                cookie: ANONYMOUS_COOKIE,
                csrf: CSRF_TOKEN,
            }),
            bodyFor(operationAt('/api/notifications/{id}/read', 'post')),
        )
        expect(anonymous.status).toBe(401)
        expectDescribed(operationAt('/api/notifications/{id}/read', 'post'), anonymous)
    })

    it('several statuses: the avatar upload answers 200, 401, 403 and 415, each as described', async () => {
        const operation = operationAt('/api/avatar/upload', 'post')
        expect(Object.keys(operation.responses)).toEqual(
            expect.arrayContaining(['200', '401', '403', '415', 'default']),
        )
        const body = bodyFor(operation)

        const answers = {
            ok: await send(
                'POST',
                '/api/avatar/upload',
                securityHeaders(operation, signedIn),
                body,
            ),
            // No session cookie: refused before the body (signedInBeforeBody).
            noSession: await send('POST', '/api/avatar/upload', [], body),
            noToken: await send(
                'POST',
                '/api/avatar/upload',
                securityHeaders(operation, { cookie: SIGNED_IN_COOKIE }),
                body,
            ),
            // A media type the document does not list for this body.
            wrongType: await send(
                'POST',
                '/api/avatar/upload',
                securityHeaders(operation, signedIn),
                {
                    contentType: 'application/json',
                    bytes: Buffer.from('{}'),
                },
            ),
        }

        expect(Object.values(answers).map((answer) => answer.status)).toEqual([200, 401, 403, 415])
        for (const answer of Object.values(answers)) expectDescribed(operation, answer)
    })
})
