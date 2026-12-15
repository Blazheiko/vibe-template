import { type } from '@arktype/type'
import { describe, expect, it } from 'vitest'

import { defineRawRoute } from '#vendor/routing/define-raw-route.js'
import { CanonicalErrorResponseSchema } from 'shared/responses'
import { defineRawWsRoute } from '#vendor/routing/define-ws-route.js'
import appConfig from '#config/app.js'
import { describeMiddleware } from '#vendor/routing/middleware-doc.js'
import { serializeRoutes, type RouteDocNode, type RouteDocRoute } from './serialize-routes.js'

// The doc nodes as plain records, so a test can look for fields the contract must not have.
const serialize = (routes: unknown[]): Record<string, unknown>[] =>
    serializeRoutes(routes, {}) as unknown as Record<string, unknown>[]

interface JsonSchemaForTest {
    anyOf?: JsonSchemaForTest[]
    properties?: Record<string, unknown>
    required?: string[]
}

interface SerializedSchemaForTest {
    expression?: unknown
    fields?: unknown[]
    jsonSchema?: JsonSchemaForTest
}

function getSerializedSchema(
    route: Record<string, unknown>,
    key: 'inputSchema' | 'outputSchema',
): SerializedSchemaForTest {
    const schema = route[key] as SerializedSchemaForTest | undefined
    expect(schema).toBeDefined()
    return schema!
}

describe('serializeRoutes', () => {
    it('extracts inputSchema through validator.describe()', () => {
        const schema = type({
            email: 'string.email',
        })

        const routes = [
            defineRawRoute({
                url: '/login',
                method: 'post',
                validator: schema,
                handler: () => ({ ok: true }),
            }),
        ]

        const [result] = serialize(routes)
        expect(result).toBeDefined()

        expect(result?.['validator']).toBeUndefined()
        expect(result).not.toHaveProperty('handler')
        expect(result?.['inputSchema']).toMatchObject({
            expression: expect.any(String),
            fields: expect.any(Array),
            jsonSchema: expect.objectContaining({
                type: 'object',
                properties: expect.any(Object),
            }),
        })
    })

    it('serializes union request schemas through JSON Schema anyOf', () => {
        const routes = [
            defineRawRoute({
                url: '/sign-in',
                method: 'post',
                // A union request schema: either an email or a phone sign-in.
                validator: type.or(
                    { email: 'string.email', password: 'string' },
                    { phone: 'string', password: 'string' },
                ),
                handler: () => ({ ok: true }),
            }),
        ]

        const [result] = serialize(routes)
        expect(result).toBeDefined()

        const inputSchema = getSerializedSchema(result!, 'inputSchema')
        expect(inputSchema.expression).toEqual(expect.any(String))
        expect(inputSchema.fields).toHaveLength(0)
        expect(inputSchema.jsonSchema?.anyOf).toHaveLength(2)

        const branchProperties =
            inputSchema.jsonSchema?.anyOf?.map((branch) => Object.keys(branch.properties ?? {})) ??
            []

        expect(branchProperties.some((keys) => keys.includes('email'))).toBe(true)
        expect(branchProperties.some((keys) => keys.includes('phone'))).toBe(true)
    })

    it('serializes union response schemas through JSON Schema anyOf', () => {
        const successSchema = type({
            status: "'success'",
            message: 'string',
        })

        const routes = [
            defineRawRoute({
                url: '/register',
                method: 'post',
                ResponseSchema: type.or(successSchema, CanonicalErrorResponseSchema),
                handler: () => ({ status: 'success' as const, message: 'ok' }),
            }),
        ]

        const [result] = serialize(routes)
        expect(result).toBeDefined()

        const outputSchema = getSerializedSchema(result!, 'outputSchema')
        expect(outputSchema.expression).toEqual(expect.any(String))
        expect(outputSchema.fields).toHaveLength(0)
        expect(outputSchema.jsonSchema?.anyOf).toHaveLength(2)

        const statusSchemas =
            outputSchema.jsonSchema?.anyOf?.map(
                (branch) => branch.properties?.['status'] as { const?: unknown } | undefined,
            ) ?? []

        expect(statusSchemas).toContainEqual(expect.objectContaining({ const: 'success' }))
        expect(statusSchemas).toContainEqual(expect.objectContaining({ const: 'error' }))
    })

    it('keeps non-union response schema fields', () => {
        const responseSchema = type({
            status: "'ok'",
            message: 'string',
        })

        const routes = [
            defineRawRoute({
                url: '/ping',
                method: 'get',
                ResponseSchema: responseSchema,
                handler: () => ({ status: 'ok' as const, message: 'ok' }),
            }),
        ]

        const [result] = serialize(routes)
        expect(result).toBeDefined()

        const outputSchema = getSerializedSchema(result!, 'outputSchema')
        expect(outputSchema.fields).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ name: 'status', required: true }),
                expect.objectContaining({ name: 'message', required: true }),
            ]),
        )
    })

    it('omits inputSchema when validator is absent', () => {
        const routes = [
            defineRawRoute({
                url: '/ping',
                method: 'get',
                handler: () => ({ ok: true }),
            }),
        ]

        const [result] = serialize(routes)
        expect(result).toBeDefined()

        expect(result?.['inputSchema']).toBeUndefined()
    })

    it('omits inputSchema for validators with non-ArkType describe() output', () => {
        const routes = [
            {
                url: '/native',
                method: 'post',
                handler: () => ({ ok: true }),
                validator: {
                    validate: () => ({ ok: true, value: { ok: true } }),
                    describe: () => ({ kind: 'predicate' }),
                },
            },
        ]

        const [result] = serialize(routes)
        expect(result).toBeDefined()
        expect(result?.['inputSchema']).toBeUndefined()
    })

    it('omits inputSchema when describe() returns nothing usable', () => {
        const routes = [null, 'schema', ['a'], { fields: [] }].map((described) => ({
            url: '/native',
            method: 'post',
            handler: () => ({ ok: true }),
            validator: {
                validate: () => ({ ok: true, value: {} }),
                describe: () => described,
            },
        }))

        for (const result of serialize(routes)) {
            expect(result['inputSchema']).toBeUndefined()
        }
    })
})

const nativeRoute = (key: 'validator' | 'queryValidator', described: unknown) => ({
    url: '/native',
    method: 'post',
    handler: () => ({ ok: true }),
    [key]: {
        validate: () => ({ ok: true, value: {} }),
        describe: () => described,
    },
})

describe('serializeRoutes with non-ArkType describe()', () => {
    it('passes a ready descriptor through, dropping malformed fields', () => {
        const jsonSchema = { type: 'object' }
        const [result] = serialize([
            nativeRoute('validator', {
                expression: '{ name: string }',
                fields: [
                    { name: 'name', type: 'string', required: true },
                    { name: 'broken', type: 1 },
                    'junk',
                ],
                jsonSchema,
            }),
        ])

        expect(result?.['inputSchema']).toEqual({
            expression: '{ name: string }',
            fields: [{ name: 'name', type: 'string', required: true }],
            jsonSchema,
        })
    })

    it('gives a descriptor without fields an empty list', () => {
        const [result] = serialize([nativeRoute('validator', { expression: 'custom' })])

        expect(result?.['inputSchema']).toEqual({ expression: 'custom', fields: [] })
    })

    it('reads a plain JSON Schema object', () => {
        const jsonSchema = {
            type: 'object',
            properties: {
                email: { type: 'string', format: 'email' },
                age: { type: ['integer', 'null'] },
                role: { enum: ['admin', 'user'] },
                kind: { const: 'person' },
                meta: {},
            },
            required: ['email', 'kind'],
        }
        const [result] = serialize([nativeRoute('validator', jsonSchema)])

        expect(result?.['inputSchema']).toEqual({
            expression: 'object',
            fields: [
                { name: 'email', type: 'string', required: true },
                { name: 'age', type: 'integer | null', required: false },
                { name: 'role', type: '"admin" | "user"', required: false },
                { name: 'kind', type: '"person"', required: true },
                { name: 'meta', type: 'unknown', required: false },
            ],
            jsonSchema,
        })
    })

    it('keeps a JSON Schema union in jsonSchema with no top-level fields', () => {
        const jsonSchema = { anyOf: [{ type: 'string' }, { type: 'number' }] }
        const [result] = serialize([nativeRoute('validator', jsonSchema)])

        expect(result?.['inputSchema']).toEqual({ expression: 'unknown', fields: [], jsonSchema })
    })

    it('serializes a non-ArkType query validator into querySchema', () => {
        const [result] = serialize([
            nativeRoute('queryValidator', {
                type: 'object',
                properties: { page: { type: 'integer' } },
            }),
        ])

        expect(result?.['querySchema']).toMatchObject({
            fields: [{ name: 'page', type: 'integer', required: false }],
        })
        expect(result?.['queryValidator']).toBeUndefined()
    })
})

describe('serializeRoutes bodyLimits', () => {
    const handler = () => ({})
    // A JSON route without a limit of its own gets the default, not the ceiling.
    const json = { kind: 'json', maxBytes: appConfig.defaultJsonBodySize }
    const multipart = { kind: 'multipart', maxBytes: appConfig.maxMultipartBodySize }
    const bodyLimitsOf = (route: unknown): unknown => serialize([route])[0]?.['bodyLimits']

    it.each(['post', 'put', 'patch'] as const)(
        '%s without allowedContentTypes → the JSON limit',
        (method) => {
            expect(bodyLimitsOf(defineRawRoute({ url: '/x', method, handler }))).toEqual([json])
        },
    )

    it('lists each allowed type in order', () => {
        expect(
            bodyLimitsOf(
                defineRawRoute({
                    url: '/x',
                    method: 'post',
                    allowedContentTypes: ['multipart'],
                    handler,
                }),
            ),
        ).toEqual([multipart])
        expect(
            bodyLimitsOf(
                defineRawRoute({
                    url: '/x',
                    method: 'post',
                    allowedContentTypes: ['json', 'multipart'],
                    handler,
                }),
            ),
        ).toEqual([json, multipart])
    })

    it('shows the route maxBodySize where it tightens the limit, and never above the global one', () => {
        const tight = bodyLimitsOf(
            defineRawRoute({
                url: '/x',
                method: 'post',
                allowedContentTypes: ['json', 'multipart'],
                maxBodySize: 1234,
                handler,
            }),
        )
        const loose = bodyLimitsOf(
            defineRawRoute({
                url: '/x',
                method: 'post',
                allowedContentTypes: ['multipart'],
                maxBodySize: appConfig.maxMultipartBodySize * 2,
                handler,
            }),
        )

        expect(tight).toEqual([
            { kind: 'json', maxBytes: 1234 },
            { kind: 'multipart', maxBytes: 1234 },
        ])
        expect(loose).toEqual([multipart])
    })

    it('allowedContentTypes: [] → an empty list', () => {
        expect(
            bodyLimitsOf(
                defineRawRoute({ url: '/x', method: 'post', allowedContentTypes: [], handler }),
            ),
        ).toEqual([])
    })

    it.each(['get', 'delete'] as const)('%s has no bodyLimits', (method) => {
        expect(bodyLimitsOf(defineRawRoute({ url: '/x', method, handler }))).toBeUndefined()
    })

    it('a WS route has no bodyLimits', () => {
        expect(bodyLimitsOf(defineRawWsRoute({ url: 'x', handler }))).toBeUndefined()
    })

    it('is set on routes inside nested groups', () => {
        const [group] = serialize([
            { group: [{ group: [defineRawRoute({ url: '/x', method: 'patch', handler })] }] },
        ]) as { group: { group: Record<string, unknown>[] }[] }[]

        expect(group?.group[0]?.group[0]?.['bodyLimits']).toEqual([json])
    })
})

describe('serializeRoutes statuses, path parameters and security', () => {
    const handler = (): Record<string, never> => ({})
    const passThrough = async (_context: unknown, next: () => Promise<void>): Promise<void> => {
        await next()
    }
    const middlewareMap = {
        session_web: describeMiddleware(passThrough, {}),
        auth_guard: describeMiddleware(async () => {}, {
            responses: [{ status: 401, description: 'No signed-in session' }],
            security: ['sessionCookie'],
        }),
        csrf_guard: describeMiddleware(async () => {}, {
            responses: [{ status: 403, description: 'CSRF check failed' }],
            security: ['sessionCookie', 'csrfToken'],
            methods: ['post', 'put', 'patch', 'del', 'delete'],
        }),
        'can:users.read': describeMiddleware(async () => {}, {
            responses: [{ status: 403, description: 'Permission denied' }],
        }),
    }
    const statuses = (route: RouteDocNode | undefined): number[] =>
        route !== undefined && !('group' in route)
            ? (route.responses ?? []).map(({ status }) => status)
            : []
    const firstRoute = (nodes: RouteDocNode[]): RouteDocRoute => {
        const node = nodes[0]
        if (node === undefined) throw new Error('no node')
        return 'group' in node ? firstRoute(node.group) : node
    }

    it('lists the path parameters of the full path, group prefixes included', () => {
        const route = firstRoute(
            serializeRoutes(
                [
                    {
                        prefix: 'teams/:teamId',
                        group: [
                            defineRawRoute({ url: 'members/:memberId', method: 'get', handler }),
                        ],
                    },
                ],
                {},
            ),
        )
        expect(route.pathParams).toEqual(['teamId', 'memberId'])
        expect(statuses(route)).toEqual([200, 400, 429])
    })

    it('reads the path parameters of a contract route from its whole path', () => {
        const route = firstRoute(
            serializeRoutes(
                [
                    {
                        prefix: 'push-subscriptions',
                        group: [
                            defineRawRoute({
                                url: '/push-subscriptions/:subscriptionId',
                                contractPath: '/push-subscriptions/:subscriptionId',
                                method: 'del',
                                handler,
                            }),
                        ],
                    },
                ],
                {},
            ),
        )
        expect(route.pathParams).toEqual(['subscriptionId'])
    })

    it('a route without parameters has no pathParams', () => {
        const route = firstRoute(
            serializeRoutes([defineRawRoute({ url: 'ping', method: 'get', handler })], {}),
        )
        expect(route).not.toHaveProperty('pathParams')
        expect(route).not.toHaveProperty('security')
        expect(route.responses).toEqual([
            { status: 200, description: 'Success' },
            { status: 429, description: 'Rate limit exceeded' },
        ])
    })

    it('takes the statuses and security of the middlewares inherited from the groups', () => {
        const route = firstRoute(
            serializeRoutes(
                [
                    {
                        prefix: 'admin',
                        middlewares: ['session_web', 'csrf_guard'],
                        group: [
                            {
                                prefix: 'users',
                                middlewares: ['auth_guard'],
                                group: [
                                    defineRawRoute({
                                        url: 'ban',
                                        method: 'post',
                                        middlewares: ['can:users.read'],
                                        validator: type({ id: 'string' }),
                                        handler,
                                    }),
                                ],
                            },
                        ],
                    },
                ],
                middlewareMap,
            ),
        )
        // The route itself names only its permission.
        expect(route.middlewares).toEqual(['can:users.read'])
        expect(route.security).toEqual(['sessionCookie', 'csrfToken'])
        expect(route.responses).toEqual([
            { status: 200, description: 'Success' },
            { status: 400, description: 'Malformed body' },
            { status: 401, description: 'No signed-in session' },
            { status: 403, description: 'CSRF check failed; Permission denied' },
            { status: 413, description: 'Body too large' },
            { status: 415, description: 'Content type not allowed' },
            { status: 422, description: 'Validation failed' },
            { status: 429, description: 'Rate limit exceeded' },
        ])
    })

    it('leaves out a middleware that does not act on the route method', () => {
        const route = firstRoute(
            serializeRoutes(
                [
                    {
                        prefix: 'items',
                        middlewares: ['session_web', 'csrf_guard'],
                        group: [defineRawRoute({ url: 'list', method: 'get', handler })],
                    },
                ],
                middlewareMap,
            ),
        )
        expect(route).not.toHaveProperty('security')
        expect(statuses(route)).toEqual([200, 429])
    })

    // The kernel describes every middleware it has (kernel-middleware-docs.spec.ts); the core
    // only reads what it is given.
    it('an empty description, or a name missing from the map, adds nothing', () => {
        const route = firstRoute(
            serializeRoutes(
                [
                    defineRawRoute({
                        url: 'x',
                        method: 'get',
                        middlewares: ['session_web', 'unknown'],
                        handler,
                    }),
                ],
                middlewareMap,
            ),
        )
        expect(statuses(route)).toEqual([200, 429])
    })

    it('an answer a route setting exempts it from is left out for that route', () => {
        const recovery = describeMiddleware(async () => {}, {
            responses: [{ status: 403, description: 'Recovery', unlessRoute: 'allowInRecovery' }],
        })
        const routes = serializeRoutes(
            [
                defineRawRoute({ url: 'a', method: 'get', middlewares: ['recovery'], handler }),
                defineRawRoute({
                    url: 'b',
                    method: 'get',
                    middlewares: ['recovery'],
                    allowInRecovery: true,
                    handler,
                }),
            ],
            { recovery },
        )
        expect(routes.map((route) => statuses(route))).toEqual([
            [200, 403, 429],
            [200, 429],
        ])
        expect(JSON.stringify(routes)).not.toContain('unlessRoute')
    })

    it('signedInBeforeBody needs the session cookie and answers 401', () => {
        const route = firstRoute(
            serializeRoutes(
                [
                    defineRawRoute({
                        url: 'upload',
                        method: 'post',
                        allowedContentTypes: ['multipart'],
                        multipartFiles: [{ name: 'picture', required: true }],
                        signedInBeforeBody: true,
                        handler,
                    }),
                ],
                {},
            ),
        )
        expect(route.security).toEqual(['sessionCookie'])
        expect(route.files).toEqual([{ name: 'picture', required: true }])
        expect(statuses(route)).toEqual([200, 400, 401, 413, 415, 429])
    })

    it('a WS route gets no statuses, path parameters or security', () => {
        const route = firstRoute(
            serializeRoutes(
                [
                    {
                        prefix: '',
                        middlewares: ['auth_guard'],
                        group: [
                            defineRawWsRoute({
                                url: 'chat/:room',
                                validator: undefined,
                                handler: () => ({}),
                            }),
                        ],
                    },
                ],
                middlewareMap,
            ),
        )
        expect(route).not.toHaveProperty('responses')
        expect(route).not.toHaveProperty('pathParams')
        expect(route).not.toHaveProperty('security')
    })

    it('describes a morph by its input and drops an undefined branch', () => {
        const route = firstRoute(
            serializeRoutes(
                [
                    defineRawRoute({
                        url: 'list',
                        method: 'get',
                        queryValidator: type({
                            page: 'string.integer.parse',
                            'limit?': 'number | undefined',
                        }),
                        handler,
                    }),
                ],
                {},
            ),
        )
        expect(route.querySchema?.jsonSchema).toMatchObject({
            properties: {
                page: { type: 'string' },
                limit: { anyOf: [{ type: 'number' }, { not: {} }] },
            },
            required: ['page'],
        })
    })
})

describe('serializeRoutes successStatus', () => {
    const handler = (): Record<string, never> => ({})
    const routeOf = (successStatus: 201 | 202 | 302 | undefined): RouteDocRoute => {
        const [node] = serializeRoutes(
            [
                defineRawRoute({
                    url: 'x',
                    method: 'post',
                    ...(successStatus !== undefined ? { successStatus } : {}),
                    handler,
                }),
            ],
            {},
        )
        if (node === undefined || 'group' in node) throw new Error('no route')
        return node
    }

    it('lists a declared success status in place of 200', () => {
        const created = routeOf(201)
        expect(created.successStatus).toBe(201)
        expect(created.responses?.[0]).toEqual({ status: 201, description: 'Created' })
        expect(created.responses?.map(({ status }) => status)).not.toContain(200)
        expect(routeOf(302).responses?.find(({ status }) => status === 302)?.description).toBe(
            'Redirect (Location header)',
        )
    })

    it('a route without one keeps 200 and no successStatus field', () => {
        const plain = routeOf(undefined)
        expect(plain).not.toHaveProperty('successStatus')
        expect(plain.responses?.[0]).toEqual({ status: 200, description: 'Success' })
    })
})
