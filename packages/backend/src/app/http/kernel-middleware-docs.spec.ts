import { describe, expect, it, vi } from 'vitest'

import { middlewareDocOf } from '#vendor/routing/middleware-doc.js'

// Every HTTP middleware of the kernel describes what it answers and what it needs
// (describeMiddleware): the routes doc and OpenAPI list a route's statuses and security from
// these descriptions, and an undescribed middleware would leave its answers out in silence. A
// middleware that answers nothing of its own carries an explicit empty description.

vi.mock('#database/db.js', () => ({ db: {}, pool: {} }))
vi.mock('#database/redis.js', () => ({
    default: {},
    redisHealth: {},
    withRedis: vi.fn(),
    connectMainRedis: vi.fn(),
}))
vi.stubEnv('APP_KEY', 'a'.repeat(32))

const { httpMiddlewares } = await import('./kernel.js')

describe('the descriptions of the kernel middlewares', () => {
    it('every HTTP middleware has one', () => {
        const undescribed = Object.entries(httpMiddlewares)
            .filter(([, middleware]) => middlewareDocOf(middleware) === undefined)
            .map(([name]) => name)
        expect(undescribed).toEqual([])
    })

    it('session_web: the recovery refusal (unless allowInRecovery) and the store outage', () => {
        expect(middlewareDocOf(httpMiddlewares.session_web)?.responses).toEqual([
            expect.objectContaining({ status: 403, unlessRoute: 'allowInRecovery' }),
            expect.objectContaining({ status: 503 }),
        ])
        expect(middlewareDocOf(httpMiddlewares.session_web)?.security).toBeUndefined()
    })

    it('auth_guard and csrf_guard name their schemes', () => {
        expect(middlewareDocOf(httpMiddlewares.auth_guard)?.security).toEqual(['sessionCookie'])
        expect(middlewareDocOf(httpMiddlewares.csrf_guard)?.security).toEqual([
            'sessionCookie',
            'csrfToken',
        ])
    })
})
