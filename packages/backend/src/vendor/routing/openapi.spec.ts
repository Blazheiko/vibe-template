import { type } from '@arktype/type'
import { describe, expect, it } from 'vitest'

import { defineRawRoute } from '#vendor/routing/define-raw-route.js'
import { defineRawWsRoute } from '#vendor/routing/define-ws-route.js'
import { describeMiddleware } from '#vendor/routing/middleware-doc.js'
import { buildOpenApiDocument, type OpenApiOptions } from '#vendor/routing/openapi.js'
import { serializeRoutesDoc } from '#vendor/routing/serialize-routes.js'
import { openApiProblems } from '../../test-support/openapi-validate.js'

const handler = (): Record<string, never> => ({})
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
const ErrorSchema = type({ status: "'error'", code: 'string', message: 'string' })

const httpRoutes = [
    {
        prefix: 'items',
        middlewares: ['session_web', 'csrf_guard'],
        group: [
            defineRawRoute({
                url: 'list',
                method: 'get',
                description: 'A page of items',
                queryValidator: type({ page: 'string.integer.parse', 'q?': 'string' }),
                ResponseSchema: type.or({ status: "'ok'", items: 'string[]' }, ErrorSchema),
                handler: () => ({ status: 'ok' as const, items: [] }),
            }),
            {
                prefix: ':itemId',
                middlewares: ['auth_guard'],
                group: [
                    defineRawRoute({
                        url: 'rename',
                        method: 'post',
                        validator: type({ name: 'string' }),
                        handler,
                    }),
                    defineRawRoute({
                        url: 'picture',
                        method: 'put',
                        allowedContentTypes: ['multipart'],
                        multipartFiles: [
                            { name: 'picture', required: true },
                            { name: 'thumbnail', required: false },
                        ],
                        validator: type({ 'caption?': 'string' }),
                        handler,
                    }),
                ],
            },
        ],
    },
    {
        prefix: 'orders',
        group: [
            defineRawRoute({
                url: '/orders/:orderId',
                contractPath: '/orders/:orderId',
                method: 'del',
                handler,
            }),
        ],
    },
]
const wsRoutes = [defineRawWsRoute({ url: 'chat/send', validator: undefined, handler: () => ({}) })]

const options: OpenApiOptions = {
    info: { title: 'Test API', version: '1.0.0' },
    security: { sessionCookie: 'sid', csrfHeader: 'x-csrf' },
    errorSchema: { type: 'object', properties: { status: { const: 'error' } } },
}
const document = buildOpenApiDocument(
    serializeRoutesDoc(httpRoutes, wsRoutes, 'api', middlewares),
    options,
)

// The core's own rule for a path parameter value (parameter-checker.ts), written out here so a
// change of it shows in this test.
const PATH_SCHEMA = { type: 'string', maxLength: 256, pattern: '^[a-zA-Z0-9\\-_./]*$' }

describe('buildOpenApiDocument', () => {
    it('is a valid OpenAPI 3.1 document', () => {
        expect(openApiProblems(document)).toEqual([])
        expect(document.openapi).toBe('3.1.0')
    })

    it('puts each route at its full path, `:name` as `{name}`, and leaves WS out', () => {
        expect(Object.keys(document.paths).sort()).toEqual([
            '/api/items/list',
            '/api/items/{itemId}/picture',
            '/api/items/{itemId}/rename',
            '/api/orders/{orderId}',
        ])
        expect(JSON.stringify(document)).not.toContain('chat/send')
    })

    it('declares the path parameters, the group prefix ones included', () => {
        expect(document.paths['/api/items/{itemId}/rename']?.post?.parameters).toEqual([
            { name: 'itemId', in: 'path', required: true, schema: PATH_SCHEMA },
        ])
        expect(document.paths['/api/orders/{orderId}']?.delete?.parameters).toEqual([
            { name: 'orderId', in: 'path', required: true, schema: PATH_SCHEMA },
        ])
    })

    it('turns the query schema into query parameters, by what a client sends', () => {
        const parameters = document.paths['/api/items/list']?.get?.parameters ?? []
        expect(parameters.map(({ name, required }) => ({ name, required }))).toEqual([
            { name: 'page', required: true },
            { name: 'q', required: false },
        ])
        expect(parameters[0]?.schema).toMatchObject({ type: 'string' })
    })

    it('takes the security of the middlewares, inherited ones included, by method', () => {
        expect(document.paths['/api/items/list']?.get?.security).toEqual([])
        expect(document.paths['/api/items/{itemId}/rename']?.post?.security).toEqual([
            { sessionCookie: [], csrfToken: [] },
        ])
        expect(document.paths['/api/orders/{orderId}']?.delete?.security).toEqual([])
        expect(document.components.securitySchemes.sessionCookie).toMatchObject({
            type: 'apiKey',
            in: 'cookie',
            name: 'sid',
        })
        expect(document.components.securitySchemes.csrfToken).toMatchObject({
            type: 'apiKey',
            in: 'header',
            name: 'x-csrf',
        })
        expect(document.paths['/api/items/{itemId}/rename']?.post?.['x-middlewares']).toEqual([
            'session_web',
            'csrf_guard',
            'auth_guard',
        ])
    })

    it('describes each status: the success without the error branch, the errors by the envelope', () => {
        const responses = document.paths['/api/items/list']?.get?.responses ?? {}
        expect(Object.keys(responses)).toEqual(['200', '422', '429', 'default'])
        expect(responses['200']?.content?.['application/json']?.schema).toEqual({
            type: 'object',
            properties: {
                items: { type: 'array', items: { type: 'string' } },
                status: { const: 'ok' },
            },
            required: ['items', 'status'],
        })
        expect(responses['422']?.content?.['application/json']?.schema).toEqual({
            $ref: '#/components/schemas/ErrorResponse',
        })
        expect(document.components.schemas.ErrorResponse).toEqual(options.errorSchema)

        const rename = document.paths['/api/items/{itemId}/rename']?.post?.responses ?? {}
        expect(Object.keys(rename)).toEqual([
            '200',
            '400',
            '401',
            '403',
            '413',
            '415',
            '422',
            '429',
            'default',
        ])
    })

    it('describes a multipart body: the text fields and one binary part per file', () => {
        const body = document.paths['/api/items/{itemId}/picture']?.put?.requestBody
        expect(body?.required).toBe(true)
        expect(Object.keys(body?.content ?? {})).toEqual(['multipart/form-data'])
        expect(body?.content['multipart/form-data']?.schema).toMatchObject({
            type: 'object',
            properties: {
                caption: { type: 'string' },
                picture: { type: 'string', contentMediaType: 'application/octet-stream' },
                thumbnail: { type: 'string', contentMediaType: 'application/octet-stream' },
            },
            // An optional file is described but not required.
            required: ['picture'],
        })
    })

    it('operation ids keep a parameter apart from a literal segment of the same name', () => {
        const routes = [
            defineRawRoute({ url: 'x/:id', method: 'get', handler }),
            defineRawRoute({ url: 'x/id', method: 'get', handler }),
        ]
        const doc = buildOpenApiDocument(serializeRoutesDoc(routes, [], 'api', {}), options)
        expect(doc.paths['/api/x/{id}']?.get?.operationId).toBe('get_x_ById')
        expect(doc.paths['/api/x/id']?.get?.operationId).toBe('get_x_id')
    })

    it('a body that `{}` satisfies is not required; one with required fields is', () => {
        const routes = [
            defineRawRoute({ url: 'empty', method: 'post', validator: type({}), handler }),
            defineRawRoute({
                url: 'optional',
                method: 'post',
                validator: type({ 'a?': 'string' }),
                handler,
            }),
        ]
        const doc = buildOpenApiDocument(serializeRoutesDoc(routes, [], 'api', {}), options)
        expect(doc.paths['/api/empty']?.post?.requestBody?.required).toBe(false)
        expect(doc.paths['/api/optional']?.post?.requestBody?.required).toBe(false)
        expect(document.paths['/api/items/{itemId}/rename']?.post?.requestBody?.required).toBe(true)
        expect(document.paths['/api/items/{itemId}/picture']?.put?.requestBody?.required).toBe(true)
    })

    it('a JSON body is the body schema', () => {
        const body = document.paths['/api/items/{itemId}/rename']?.post?.requestBody
        expect(body?.content['application/json']?.schema).toMatchObject({
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
        })
    })

    it('without an error schema, the errors get a minimal envelope', () => {
        const { errorSchema: _omitted, ...withoutError } = options
        const minimal = buildOpenApiDocument(
            serializeRoutesDoc(httpRoutes, [], 'api', {}),
            withoutError,
        )
        expect(minimal.components.schemas.ErrorResponse).toMatchObject({
            required: ['status', 'code', 'message'],
        })
        expect(openApiProblems(minimal)).toEqual([])
    })

    it('refuses two routes with the same method and path', () => {
        const twice = [
            defineRawRoute({ url: 'a', method: 'get', handler }),
            defineRawRoute({ url: '/a', method: 'get', handler }),
        ]
        expect(() =>
            buildOpenApiDocument(serializeRoutesDoc(twice, [], 'api', {}), options),
        ).toThrow('two routes for GET /api/a')
    })

    it('the validator catches a broken document', () => {
        expect(openApiProblems({ openapi: '3.0.0', info: {} })).not.toEqual([])
        expect(
            openApiProblems({ ...document, paths: { '/x': { get: { responses: { 200: {} } } } } }),
        ).not.toEqual([])
        expect(
            openApiProblems({
                ...document,
                components: { ...document.components, schemas: { ErrorResponse: { type: 7 } } },
            }),
        ).not.toEqual([])
    })
})
