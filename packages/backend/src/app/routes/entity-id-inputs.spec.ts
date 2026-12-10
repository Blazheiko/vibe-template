import { type } from '@arktype/type'
import { Result } from 'better-result'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
    AdminAuditEventsQuerySchema,
    ListNotificationsQuerySchema,
    ReadAllNotificationsInputSchema,
    SupportChatHistoryQuerySchema,
    UnlinkSignInMethodInputSchema,
} from 'shared/schemas'
import type { AppResult } from '#app/services/shared/errors.js'
import { respond } from '#app/controllers/shared/controller-error.js'
import type * as AuditEventsQuery from '#app/features/admin/audit-events-query-service.js'
import type { UserId } from '#app/domain/ids.js'
import {
    call,
    firstArg,
    notFoundResult,
    TOO_BIG,
    USER_7,
} from '../../test-support/controller-inputs.js'

// feat-262 (plan, contract table): every input that carries a row id, with '0', '007' and 2^63.
// Each controller is called with its services mocked, so the test sees what reaches the service
// (or the status the controller answers); a schema row is checked against the schema itself,
// the way the router validates it before the controller runs (a rejection is 422). The controllers
// of a module have their rows next to them: app/features/support/support-id-inputs.spec.ts,
// app/features/llm-usage/llm-usage-id-inputs.spec.ts.

const mocks = vi.hoisted(() => ({
    listUsers: vi.fn(),
    assign: vi.fn(),
    reset: vi.fn(),
    listHistory: vi.fn(),
    getOnlineUserDetail: vi.fn(),
    listAuditEvents: vi.fn(),
    getSubscription: vi.fn(),
    renamePasskey: vi.fn(),
    markRead: vi.fn(),
    listNotifications: vi.fn(),
    readAll: vi.fn(),
    unlink: vi.fn(),
}))

vi.mock('#app/features/admin/admin-user-service.js', () => ({
    adminUserService: { listUsers: mocks.listUsers },
}))
vi.mock('#app/services/user/role-assignment-service.js', () => ({
    roleAssignmentService: { assign: mocks.assign },
}))
vi.mock('#app/features/mfa/mfa-reset-service.js', () => ({
    mfaResetService: { reset: mocks.reset },
}))
vi.mock('#app/features/admin/admin-online-history-service.js', () => ({
    adminOnlineHistoryService: { listHistory: mocks.listHistory },
}))
vi.mock('#app/features/admin/admin-online-users-service.js', () => ({
    adminOnlineUsersService: {
        listOnlineUsers: vi.fn(),
        getOnlineUserDetail: mocks.getOnlineUserDetail,
    },
}))
vi.mock('#app/features/admin/audit-events-query-service.js', () => ({
    auditEventsQueryService: { list: mocks.listAuditEvents },
}))
vi.mock('#app/features/push-subscriptions/push-subscription-service.js', () => ({
    pushSubscriptionService: { getSubscription: mocks.getSubscription },
}))
vi.mock('#app/features/push-subscriptions/push-notification-sender-service.js', () => ({
    pushNotificationSenderService: {},
}))
vi.mock('#app/features/mfa/passkey-service.js', () => ({
    passkeyService: { rename: mocks.renamePasskey },
}))
vi.mock('#app/features/notifications/notification-center-service.js', () => ({
    notificationCenterService: {
        markRead: mocks.markRead,
        list: mocks.listNotifications,
        readAll: mocks.readAll,
    },
}))
vi.mock('#app/features/oauth/sign-in-methods-service.js', () => ({
    signInMethodsService: { unlink: mocks.unlink },
}))
const { default: AdminUserController } =
    await import('#app/features/admin/admin-user-controller.js')
const { default: AdminOnlineHistoryController } =
    await import('#app/features/admin/admin-online-history-controller.js')
const { default: AdminOnlineUserController } =
    await import('#app/features/admin/admin-online-user-controller.js')
const { default: AdminAuditEventsController } =
    await import('#app/features/admin/admin-audit-events-controller.js')
const { default: PushSubscriptionController } =
    await import('#app/features/push-subscriptions/push-subscription-controller.js')
const { default: PasskeyController } = await import('#app/features/mfa/passkey-controller.js')
const { default: NotificationController } =
    await import('#app/features/notifications/notification-controller.js')
const { default: SignInMethodsController } =
    await import('#app/features/oauth/sign-in-methods-controller.js')
// The service module is mocked above; the cursor codec is read from the real one.
const { decodeAuditCursor } = await vi.importActual<typeof AuditEventsQuery>(
    '#app/features/admin/audit-events-query-service.js',
)

/** A handler of an authenticated group answers an AppResult; its route maps an error the same way. */
const notification =
    (handler: (context: never) => Promise<AppResult<unknown>>) =>
    async (context: never): Promise<unknown> =>
        respond(context, await handler(context))

const accepts = (schema: (value: unknown) => unknown, value: unknown) =>
    !(schema(value) instanceof type.errors)

afterEach(() => {
    vi.clearAllMocks()
})

function arrangeServices() {
    const page = { items: [], total: 0, limit: 20, nextCursor: null, hasMore: false }
    mocks.listUsers.mockResolvedValue(page)
    mocks.listHistory.mockResolvedValue(page)
    mocks.assign.mockResolvedValue(notFoundResult())
    mocks.reset.mockResolvedValue(notFoundResult())
    mocks.getOnlineUserDetail.mockResolvedValue(undefined)
    mocks.listAuditEvents.mockResolvedValue(Result.ok({ items: [], nextCursor: null }))
    mocks.getSubscription.mockResolvedValue(notFoundResult())
    mocks.renamePasskey.mockResolvedValue(notFoundResult())
    mocks.markRead.mockResolvedValue(notFoundResult())
    mocks.listNotifications.mockResolvedValue(Result.ok({ items: [], nextCursor: null }))
    mocks.readAll.mockResolvedValue(Result.ok({ updated: 0 }))
    mocks.unlink.mockResolvedValue(notFoundResult())
}

describe('feat-262 contract table: controller inputs', () => {
    describe.each([
        {
            name: 'admin users ?userId',
            status: 400,
            run: (raw: string) =>
                call((c) => AdminUserController.list(c, USER_7), {
                    query: { userId: raw, limit: 20 },
                }),
            got: () => firstArg(mocks.listUsers, (a) => (a[0] as { userId?: UserId }).userId),
        },
        {
            name: 'admin users ?cursor',
            status: 400,
            run: (raw: string) =>
                call((c) => AdminUserController.list(c, USER_7), {
                    query: { cursor: raw, limit: 20 },
                }),
            got: () => firstArg(mocks.listUsers, (a) => (a[0] as { cursor?: bigint }).cursor),
        },
        {
            name: 'admin users :id (setRole)',
            status: 400,
            run: (raw: string) =>
                call((c) => AdminUserController.setRole(c, USER_7), {
                    params: { id: raw },
                    payload: { role: 'user' },
                }),
            got: () =>
                firstArg(mocks.assign, (a) => (a[0] as { targetUserId: UserId }).targetUserId),
        },
        {
            name: 'admin users :id (resetMfa)',
            status: 400,
            run: (raw: string) =>
                call((c) => AdminUserController.resetMfa(c, USER_7), {
                    params: { id: raw },
                    payload: { reason: 'lost device' },
                }),
            got: () =>
                firstArg(mocks.reset, (a) => (a[0] as { targetUserId: UserId }).targetUserId),
        },
        {
            name: 'online history ?userId',
            status: 400,
            run: (raw: string) =>
                call((c) => AdminOnlineHistoryController.list(c, USER_7), {
                    query: { userId: raw, limit: 20 },
                }),
            got: () => firstArg(mocks.listHistory, (a) => (a[0] as { userId?: UserId }).userId),
        },
        {
            name: 'online history ?cursor',
            status: 400,
            run: (raw: string) =>
                call((c) => AdminOnlineHistoryController.list(c, USER_7), {
                    query: { cursor: raw, limit: 20 },
                }),
            got: () => firstArg(mocks.listHistory, (a) => (a[0] as { cursor?: bigint }).cursor),
        },
        {
            name: 'online user :id',
            status: 400,
            run: (raw: string) =>
                call((c) => AdminOnlineUserController.getById(c, USER_7), { params: { id: raw } }),
            got: () => firstArg(mocks.getOnlineUserDetail, (a) => a[0]),
        },
        {
            name: 'push :subscriptionId',
            status: 404,
            run: (raw: string) =>
                call((c) => PushSubscriptionController.getSubscription(c, USER_7), {
                    params: { subscriptionId: raw },
                }),
            got: () => firstArg(mocks.getSubscription, (a) => a[1]),
        },
    ])('$name: id constructor', ({ status, run, got }) => {
        it.each(['0', '007', TOO_BIG, ' 1'])(
            'answers %j with %s before the service',
            async (raw) => {
                arrangeServices()
                expect(await run(raw)).toBe(status)
                expect(got()).toBeUndefined()
            },
        )

        it('passes a canonical id to the service as a bigint', async () => {
            arrangeServices()
            await run('42')
            expect(got()).toBe(42n)
        })
    })

    describe.each([
        {
            name: 'passkey :id',
            run: (raw: string) =>
                call((c) => PasskeyController.rename(c, USER_7), {
                    params: { id: raw },
                    payload: { name: 'Key' },
                }),
            got: () => firstArg(mocks.renamePasskey, (a) => a[1]),
        },
        {
            name: 'notification :id',
            run: (raw: string) =>
                call(
                    notification((c) => NotificationController.markRead(c, USER_7)),
                    {
                        params: { id: raw },
                    },
                ),
            got: () => firstArg(mocks.markRead, (a) => a[1]),
        },
    ])('$name: id constructor', ({ run, got }) => {
        it.each(['0', '007', TOO_BIG])('answers %j with 404 before the service', async (raw) => {
            arrangeServices()
            expect(await run(raw)).toBe(404)
            expect(got()).toBeUndefined()
        })

        it('passes a canonical id to the service as a bigint', async () => {
            arrangeServices()
            await run('42')
            expect(got()).toBe(42n)
        })
    })

    // The rows below are refused by the schema first (422); the controller still parses the value,
    // so a request that skipped the schema cannot reach a query with it either.
    it('audit events: a 2^63 actor or target is also 400 invalid_user_id in the controller', async () => {
        arrangeServices()
        expect(
            await call((c) => AdminAuditEventsController.list(c, USER_7), {
                query: { actorUserId: TOO_BIG },
            }),
        ).toBe(400)
        expect(
            await call((c) => AdminAuditEventsController.list(c, USER_7), {
                query: { targetUserId: TOO_BIG },
            }),
        ).toBe(400)
        expect(mocks.listAuditEvents).not.toHaveBeenCalled()
    })

    it.each(['0', TOO_BIG])('notifications ?before=%j is also 400 invalid_cursor', async (raw) => {
        arrangeServices()
        expect(
            await call(
                notification((c) => NotificationController.list(c, USER_7)),
                {
                    query: { before: raw, limit: 20 },
                },
            ),
        ).toBe(400)
        expect(mocks.listNotifications).not.toHaveBeenCalled()
    })

    it('notifications upTo of 2^63 is also 400 invalid_up_to', async () => {
        arrangeServices()
        expect(
            await call(
                notification((c) => NotificationController.readAll(c, USER_7)),
                {
                    payload: { upTo: TOO_BIG },
                },
            ),
        ).toBe(400)
        expect(mocks.readAll).not.toHaveBeenCalled()
    })

    it('unlink: a 2^63 id is 404 without reaching the service', async () => {
        arrangeServices()
        expect(
            await call((c) => SignInMethodsController.unlink(c, USER_7), {
                payload: { id: TOO_BIG },
            }),
        ).toBe(404)
        expect(mocks.unlink).not.toHaveBeenCalled()
    })
})

describe('feat-262 contract table: schema inputs (after)', () => {
    const REFUSED = ['0', '007', TOO_BIG, ' 1', '-5', 'abc']

    it.each(REFUSED)('audit events ?actorUserId / ?targetUserId=%j is refused (422)', (raw) => {
        expect(accepts(AdminAuditEventsQuerySchema, { actorUserId: raw })).toBe(false)
        expect(accepts(AdminAuditEventsQuerySchema, { targetUserId: raw })).toBe(false)
    })

    it.each(REFUSED)('support ?before=%j is refused (422)', (raw) => {
        expect(accepts(SupportChatHistoryQuerySchema, { before: raw })).toBe(false)
    })

    it.each(REFUSED)('notifications ?before and upTo=%j are refused (422)', (raw) => {
        expect(accepts(ListNotificationsQuerySchema, { before: raw })).toBe(false)
        expect(accepts(ReadAllNotificationsInputSchema, { upTo: raw })).toBe(false)
    })

    it.each(REFUSED)('unlink body id %j is refused (422)', (raw) => {
        expect(accepts(UnlinkSignInMethodInputSchema, { id: raw })).toBe(false)
    })

    it('every schema row takes the largest id', () => {
        const max = '9223372036854775807'
        expect(accepts(AdminAuditEventsQuerySchema, { actorUserId: max })).toBe(true)
        expect(accepts(SupportChatHistoryQuerySchema, { before: max })).toBe(true)
        expect(accepts(ListNotificationsQuerySchema, { before: max })).toBe(true)
        expect(accepts(ReadAllNotificationsInputSchema, { upTo: max })).toBe(true)
        expect(accepts(UnlinkSignInMethodInputSchema, { id: max })).toBe(true)
    })
})

describe('feat-262 contract table: the audit-log cursor', () => {
    const cursorOf = (id: string) =>
        Buffer.from(`2026-11-25 10:00:00.123456|${id}`, 'utf8').toString('base64url')

    it.each(['0', '007', TOO_BIG, ' 1'])('a cursor with id %j is not a cursor', (id) => {
        expect(decodeAuditCursor(cursorOf(id))).toBeNull()
    })

    it('a cursor with the largest id is read', () => {
        expect(decodeAuditCursor(cursorOf('9223372036854775807'))).toEqual({
            occurredAt: '2026-11-25 10:00:00.123456',
            id: 9223372036854775807n,
        })
    })
})
