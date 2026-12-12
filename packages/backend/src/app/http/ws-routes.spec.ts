import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { moduleInstalled } from '../../test-support/modules.js'

import type { UserConnection } from '#vendor/types/types.js'

// The real WS route table (ws-routes.ts and the ws-routes.ts of its features) through the real
// dispatcher and WS middlewares (docs/adr/0006-websocket-contracts.md): a message to a protected
// route that its connection may not send is refused before the handler, a payload the route's
// schema refuses never reaches the handler, and the reply is checked against the route's response
// schema in both response validation modes. The handlers are spies; the data layer is offline.

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
const { logger } = vi.hoisted(() => {
    const mock = { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn(), child: vi.fn() }
    mock.child.mockReturnValue(mock)
    return { logger: mock }
})
vi.mock('#vendor/utils/logger.js', () => ({ default: logger }))
vi.mock('#database/db.js', () => ({ db: {}, pool: {} }))
vi.mock('#database/redis.js', () => ({ default: {}, redisHealth: {}, withRedis: vi.fn() }))
vi.mock('#vendor/utils/rate-limit/ws-rate-limit.js', () => ({
    default: () => ({ allowed: true }),
    createWsRateLimitErrorResponse: vi.fn(),
}))
// The response validation mode is read when the route table is normalized.
const validation = vi.hoisted((): { mode: 'strict' | 'log'; configError: null } => ({
    mode: 'strict',
    configError: null,
}))
vi.mock('#config/response-validation.js', () => ({ default: validation }))

const adminHandlers = vi.hoisted(() => ({
    subscribeOnlineUsers: vi.fn(),
    unsubscribeOnlineUsers: vi.fn(),
}))
vi.mock('#app/features/admin/admin-ws-controller.js', () => ({ default: adminHandlers }))
const supportService = vi.hoisted(() => ({
    admitChat: vi.fn(),
    admitOpenChat: vi.fn(),
    runChat: vi.fn(),
    runOpenChat: vi.fn(),
}))
vi.mock('#app/features/support/support-service.js', () => ({ supportService }))

vi.stubEnv('APP_KEY', 'a'.repeat(32))

const { default: wsRoutes } = await import('./ws-routes.js')
const { createWsRoutesByUrl, routesHandler } = await import('#vendor/start/router.js')
const { default: wsApiDispatcher } = await import('#vendor/routing/ws-api-dispatcher.js')
const { setMiddlewareMaps } = await import('#vendor/utils/middlewares/core/middleware-maps.js')
// The application's kernel, as initServer receives it in src/index.ts.
setMiddlewareMaps((await import('#app/middlewares/kernel.js')).appMiddlewares)
const { __resetResponseValidationLog } = await import('#vendor/validation/validate-response.js')

/** A session that meets the staff MFA rule (on by default): it proved a second factor now. */
const staffAuth = () => {
    const at = new Date().toISOString()
    return {
        v: 1,
        amr: ['pwd', 'otp'],
        aal: 2,
        authenticatedAt: at,
        verified: { pwd: at, otp: at },
    }
}

const connection = (fields: Record<string, unknown>): UserConnection =>
    ({ uuid: 'u-1', auth: staffAuth(), ...fields }) as unknown as UserConnection

const send = (event: string, userData: UserConnection, payload: unknown = null) =>
    wsApiDispatcher(
        { event: `api/${event}`, id: 'r-1', timestamp: 1, payload } as never,
        { getUserData: () => userData } as never,
        userData,
        createWsRoutesByUrl(routesHandler(wsRoutes)),
    )

beforeEach(() => {
    vi.clearAllMocks()
    logger.child.mockReturnValue(logger)
    __resetResponseValidationLog()
    validation.mode = 'strict'
    adminHandlers.subscribeOnlineUsers.mockReturnValue({ status: 'success' })
    adminHandlers.unsubscribeOnlineUsers.mockReturnValue({ status: 'success' })
})

afterEach(() => {
    validation.mode = 'strict'
})

describe('a protected WS route refuses before its handler', () => {
    it('a connection without users.read gets 403 and the handler is not called', async () => {
        const reply = await send(
            'admin/subscribe_online_users',
            connection({ userId: '7', role: 'user' }),
        )

        expect(reply).toMatchObject({
            status: '403',
            id: 'r-1',
            data: { status: 'error', code: 'forbidden', message: 'Access denied' },
        })
        expect(adminHandlers.subscribeOnlineUsers).not.toHaveBeenCalled()
    })

    it('a connection whose admin channel is paused is refused too', async () => {
        const reply = await send(
            'admin/subscribe_online_users',
            connection({ userId: '7', role: 'admin', adminChannelPaused: true }),
        )

        expect(reply).toMatchObject({ status: '403', data: { code: 'forbidden' } })
        expect(adminHandlers.subscribeOnlineUsers).not.toHaveBeenCalled()
    })

    // The baseline: the same message from an admin reaches the handler.
    it('an admin connection reaches the handler', async () => {
        const reply = await send(
            'admin/subscribe_online_users',
            connection({ userId: '7', role: 'admin' }),
        )

        expect(reply).toMatchObject({ status: '200', data: { status: 'success' }, error: null })
        expect(adminHandlers.subscribeOnlineUsers).toHaveBeenCalledOnce()
    })

    // A route of the support module.
    it.runIf(moduleInstalled('support'))(
        'a support message on a connection without a user is answered 401, nothing admitted',
        async () => {
            const reply = await send('support/support_chat', connection({ role: 'user' }), {
                message: 'hello',
            })

            expect(reply).toMatchObject({ data: { status: 'error', code: 'unauthorized' } })
            expect(supportService.admitChat).not.toHaveBeenCalled()
        },
    )

    // A route of the support module.
    it.runIf(moduleInstalled('support'))(
        'a payload the route schema refuses never reaches the handler',
        async () => {
            const reply = await send(
                'support/support_chat',
                connection({ userId: '7', role: 'user' }),
                {
                    message: 42,
                },
            )

            expect(reply).toMatchObject({
                status: 'error',
                data: null,
                error: { code: 'validation_failed' },
            })
            expect(supportService.admitChat).not.toHaveBeenCalled()
        },
    )
})

describe('the reply of a WS route is checked against its response schema', () => {
    const admin = () => connection({ userId: '7', role: 'admin' })

    beforeEach(() => {
        // A handler that leaks a field its response schema does not declare.
        adminHandlers.unsubscribeOnlineUsers.mockReturnValue({
            status: 'success',
            passwordHash: 'hash-secret',
        })
    })

    it('strict: an undeclared field fails the reply, nothing of it reaches the client', async () => {
        const reply = await send('admin/unsubscribe_online_users', admin())

        expect(reply).toMatchObject({
            status: 'error',
            data: null,
            error: { code: 'internal_error', message: 'Internal server error' },
        })
        expect(JSON.stringify(reply)).not.toContain('hash-secret')
        expect(adminHandlers.unsubscribeOnlineUsers).toHaveBeenCalledOnce()
    })

    it('log: the undeclared field is stripped and the reply is sent', async () => {
        validation.mode = 'log'
        const reply = await send('admin/unsubscribe_online_users', admin())

        expect(reply).toMatchObject({ status: '200', data: { status: 'success' }, error: null })
        expect(JSON.stringify(reply)).not.toContain('hash-secret')
        expect(logger.warn).toHaveBeenCalled()
    })

    it('every WS route of the table gets a response check', () => {
        const table = routesHandler(wsRoutes)
        expect(table.length).toBeGreaterThan(0)
        expect(
            table.filter((route) => route.responseCheck === null).map((route) => route.url),
        ).toEqual([])
    })
})
