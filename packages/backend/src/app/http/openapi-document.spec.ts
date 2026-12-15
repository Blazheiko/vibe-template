import { describe, expect, it, vi } from 'vitest'

import { openApiProblems } from '../../test-support/openapi-validate.js'

// The OpenAPI document of the application's real route table and kernel: valid OpenAPI 3.1, one
// operation per HTTP route, the wire names from the configuration.

// The real route lists import every controller; keep the data layer offline.
vi.mock('#database/db.js', () => ({ db: {}, pool: {} }))
vi.mock('#database/redis.js', () => ({
    default: {},
    redisHealth: {},
    withRedis: vi.fn(),
    connectMainRedis: vi.fn(),
}))
// Config modules validate secrets at import time.
vi.stubEnv('APP_KEY', 'a'.repeat(32))

const { appOpenApiDocument } = await import('./openapi-document.js')
const { default: httpRoutes } = await import('./http-routes.js')
const { routesHandler } = await import('#vendor/start/router.js')
const { default: sessionConfig } = await import('#config/session.js')
const { default: csrfConfig } = await import('#config/csrf.js')
const { default: appConfig } = await import('#config/app.js')

const document = appOpenApiDocument()
const operations = Object.entries(document.paths).flatMap(([path, item]) =>
    Object.entries(item).map(([method, operation]) => ({ path, method, operation })),
)
const prefix = `/${appConfig.pathPrefix}`

describe('the OpenAPI document of the application', () => {
    it('is a valid OpenAPI 3.1 document', () => {
        expect(openApiProblems(document)).toEqual([])
    })

    it('has one operation per HTTP route of the route table', () => {
        const routes = routesHandler(httpRoutes).map(
            (route) => `${route.method === 'del' ? 'delete' : route.method} /${route.url}`,
        )
        const fromDocument = operations.map(
            ({ method, path }) => `${method} ${path.replace(/\{([^}]+)\}/g, ':$1')}`,
        )
        expect(fromDocument.sort()).toEqual(routes.sort())
    })

    it('names the session cookie and the CSRF header of the configuration', () => {
        expect(document.components.securitySchemes.sessionCookie.name).toBe(
            sessionConfig.cookieName,
        )
        expect(document.components.securitySchemes.csrfToken.name).toBe(csrfConfig.headerName)
    })

    it('every unsafe operation behind csrf_guard needs the cookie and the token', () => {
        const guarded = operations.filter(
            ({ method, operation }) =>
                method !== 'get' && operation['x-middlewares'].includes('csrf_guard'),
        )
        expect(guarded.length).toBeGreaterThan(10)
        for (const { operation } of guarded) {
            expect(operation.security).toEqual([{ sessionCookie: [], csrfToken: [] }])
            expect(operation.responses['403']).toBeDefined()
        }
    })

    it('a safe operation behind auth_guard needs the cookie only', () => {
        const profile = document.paths[`${prefix}/account/profile`]?.get
        expect(profile?.security).toEqual([{ sessionCookie: [] }])
        expect(Object.keys(profile?.responses ?? {})).toContain('401')
    })

    it('the avatar upload is a multipart body with its file', () => {
        const body = document.paths[`${prefix}/avatar/upload`]?.post?.requestBody
        expect(body?.content['multipart/form-data']?.schema).toMatchObject({
            properties: { avatar: { contentMediaType: 'application/octet-stream' } },
            required: ['avatar'],
        })
    })

    it('every success answer has a schema', () => {
        const without = operations.filter(({ operation }) => {
            const success = Object.keys(operation.responses).find((status) =>
                /^2\d\d$/.test(status),
            )
            // A redirect (302) has no 2xx answer and no body to describe.
            if (success === undefined) return false
            const schema = operation.responses[success]?.content?.['application/json']?.schema
            return (
                schema === undefined ||
                (typeof schema === 'object' && Object.keys(schema).length === 0)
            )
        })
        expect(without.map(({ method, path }) => `${method} ${path}`)).toEqual([])
    })
})
