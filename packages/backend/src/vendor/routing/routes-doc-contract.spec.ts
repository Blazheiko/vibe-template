import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { type } from '@arktype/type'
import { describe, expect, it } from 'vitest'

import { defineRawRoute } from '#vendor/routing/define-raw-route.js'
import { defineRawWsRoute } from '#vendor/routing/define-ws-route.js'
import { describeMiddleware } from '#vendor/routing/middleware-doc.js'
import { serializeRoutesDoc } from './serialize-routes.js'

/**
 * The reference answer of `GET /<prefix>/doc/routes`, version 1. The external API playground
 * keeps a copy of the same file and checks its client against it, so a change of the format
 * shows in the diff of both repositories. A change here that removes, renames or retypes a
 * field raises ROUTES_DOC_VERSION (documentation/backend/routing.md).
 *
 * `UPDATE_ROUTES_DOC_FIXTURE=1` rewrites the file from the serializer.
 */
const FIXTURE = path.join(import.meta.dirname, '__fixtures__', 'routes-doc.v1.json')

const handler = (): Record<string, never> => ({})

// The middlewares the routes name: their descriptions give the statuses and the security.
const passThrough = async (_context: unknown, next: () => Promise<void>): Promise<void> => {
    await next()
}
const middlewares = {
    http: {
        session_web: passThrough,
        auth_guard: describeMiddleware(async () => {}, {
            responses: [{ status: 401, description: 'No signed-in session' }],
            security: ['sessionCookie'],
        }),
        csrf_guard: describeMiddleware(async () => {}, {
            responses: [{ status: 403, description: 'CSRF check failed' }],
            security: ['sessionCookie', 'csrfToken'],
            methods: ['post', 'put', 'patch', 'del', 'delete'],
        }),
    },
}

const httpRoutes = [
    {
        prefix: 'items',
        description: 'Items',
        middlewares: ['session_web'],
        rateLimit: { windowMs: 60_000, maxRequests: 100 },
        group: [
            defineRawRoute({
                url: 'list',
                method: 'get',
                description: 'A page of items',
                queryValidator: type({ page: 'string.integer.parse', 'q?': 'string' }),
                ResponseSchema: type({ status: "'ok'", items: 'string[]' }),
                handler: () => ({ status: 'ok' as const, items: [] }),
            }),
            // csrf_guard acts on unsafe methods only: the GET needs no scheme, the DELETE both.
            defineRawRoute({
                url: ':itemId',
                method: 'get',
                middlewares: ['csrf_guard'],
                handler,
            }),
            defineRawRoute({
                url: ':itemId',
                method: 'del',
                middlewares: ['csrf_guard'],
                handler,
            }),
            defineRawRoute({
                url: 'create',
                method: 'post',
                middlewares: ['auth_guard'],
                rateLimit: { windowMs: 60_000, maxRequests: 10 },
                validator: type({ name: 'string', 'note?': 'string' }),
                handler,
            }),
            {
                prefix: 'files',
                middlewares: [],
                group: [
                    defineRawRoute({
                        url: 'upload',
                        method: 'put',
                        allowedContentTypes: ['multipart'],
                        multipartFiles: [{ name: 'file', required: true }],
                        maxBodySize: 1_048_576,
                        handler,
                    }),
                ],
            },
        ],
    },
    {
        prefix: 'orders',
        middlewares: [],
        group: [
            // A contract route: `url` and `contractPath` are its whole path, the group prefix
            // included, so its full path is /api/orders/cancel, not /api/orders/orders/cancel.
            defineRawRoute({
                url: '/orders/cancel',
                contractPath: '/orders/cancel',
                method: 'del',
                groupRateLimit: { windowMs: 1_000, maxRequests: 5 },
                handler,
            }),
        ],
    },
    defineRawRoute({ url: 'ping', method: 'get', handler }),
]

const wsRoutes = [
    {
        prefix: '',
        middlewares: ['ws_auth'],
        group: [
            defineRawWsRoute({
                url: 'chat/send',
                description: 'Send a chat message',
                validator: type({ text: 'string' }),
                handler: () => ({}),
            }),
        ],
    },
]

describe('routes doc v1', () => {
    const doc = JSON.parse(
        JSON.stringify(serializeRoutesDoc(httpRoutes, wsRoutes, 'api', middlewares)),
    ) as unknown

    if (process.env['UPDATE_ROUTES_DOC_FIXTURE'] === '1') {
        writeFileSync(FIXTURE, `${JSON.stringify(doc, null, 4)}\n`)
    }

    it('is exactly the reference answer routes-doc.v1.json', () => {
        expect(doc).toEqual(JSON.parse(readFileSync(FIXTURE, 'utf8')))
    })

    it('sends no internal field of a route', () => {
        const text = JSON.stringify(doc)
        for (const key of [
            'handler',
            'validator',
            'queryValidator',
            'ResponseSchema',
            'allowedContentTypes',
            'maxBodySize',
            'multipartFiles',
            'signedInBeforeBody',
        ]) {
            expect(text).not.toContain(`"${key}"`)
        }
    })
})
