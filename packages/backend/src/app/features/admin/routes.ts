import {
    AdminAuditEventsQuerySchema,
    AdminOnlineHistoryListQuerySchema,
    AdminUserListQuerySchema,
    AUDIT_EVENTS_QUERY_ARRAYS,
    ResetUserMfaInputSchema,
    SetUserRoleInputSchema,
} from 'shared/schemas'
import {
    AdminAuditEventsResponseSchema,
    AdminOnlineHistoryListResponseSchema,
    AdminOnlineUserDetailResponseSchema,
    AdminOnlineUserListResponseSchema,
    AdminUserListResponseSchema,
    ResetUserMfaResponseSchema,
    SetUserRoleResponseSchema,
} from 'shared/responses'
import { adminContracts } from 'shared/contracts'

import type { HttpRouteList } from '#app/http/kernel.js'
import { authenticatedGroup, defineAuthenticatedRoute } from '#app/http/contract-route.js'
import AdminAuditEventsController from './admin-audit-events-controller.js'
import AdminOnlineHistoryController from './admin-online-history-controller.js'
import AdminOnlineUserController from './admin-online-user-controller.js'
import AdminUserController from './admin-user-controller.js'

// The admin area: users, roles, the MFA reset, who is online and the audit log. Each route names
// its contract and its schemas here (docs/adr/0005-route-contracts.md, "Схеми біля маршруту");
// each group is one permission, checked after `auth_guard`. The rules a permission does not cover
// (the delegation policy, the own account, the last admin, a fresh proof, the audit scope) are the
// services'.
export const adminRoutes: HttpRouteList = [
    // #region users-read-group
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: adminContracts.onlineUsers,
                schemas: { response: AdminOnlineUserListResponseSchema },
                handler: AdminOnlineUserController.list,
                description: 'List online users (admin)',
            }),
            defineAuthenticatedRoute({
                contract: adminContracts.users,
                schemas: {
                    query: AdminUserListQuerySchema,
                    response: AdminUserListResponseSchema,
                },
                handler: AdminUserController.list,
                description: 'List users with filters (admin)',
            }),
        ],
        description: 'Admin users and online users',
        middlewares: ['session_web', 'csrf_guard'],
        permissions: ['users.read'],
        prefix: 'admin',
    }),
    // #endregion users-read-group
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: adminContracts.setUserRole,
                schemas: { body: SetUserRoleInputSchema, response: SetUserRoleResponseSchema },
                handler: AdminUserController.setRole,
                description: 'Change the role of a user',
            }),
        ],
        description: 'Admin role assignment',
        rateLimit: { windowMs: 60_000, maxRequests: 30 },
        middlewares: ['session_web', 'csrf_guard'],
        permissions: ['users.roles.assign'],
        prefix: 'admin',
    }),
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: adminContracts.resetUserMfa,
                schemas: { body: ResetUserMfaInputSchema, response: ResetUserMfaResponseSchema },
                handler: AdminUserController.resetMfa,
                description:
                    'Reset the second factors of another account: needs a fresh proof; keeps the last way in',
            }),
        ],
        description: 'Admin MFA reset',
        rateLimit: { windowMs: 60_000, maxRequests: 10 },
        middlewares: ['session_web', 'csrf_guard'],
        permissions: ['users.mfa.reset'],
        prefix: 'admin',
    }),
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: adminContracts.onlineHistory,
                schemas: {
                    query: AdminOnlineHistoryListQuerySchema,
                    response: AdminOnlineHistoryListResponseSchema,
                },
                handler: AdminOnlineHistoryController.list,
                description: 'List online history records (admin)',
            }),
            defineAuthenticatedRoute({
                contract: adminContracts.onlineUser,
                schemas: { response: AdminOnlineUserDetailResponseSchema },
                handler: AdminOnlineUserController.getById,
                description: 'Get online user detail (admin)',
            }),
        ],
        description: 'Admin online user detail and history: phone, IP, user agent',
        middlewares: ['session_web', 'csrf_guard'],
        permissions: ['users.sensitive.read'],
        prefix: 'admin',
    }),
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: adminContracts.auditEvents,
                schemas: {
                    query: AdminAuditEventsQuerySchema,
                    response: AdminAuditEventsResponseSchema,
                },
                handler: AdminAuditEventsController.list,
                queryArrays: AUDIT_EVENTS_QUERY_ARRAYS,
                description: 'List the audit log, newest first, by filters',
            }),
        ],
        description: 'Admin audit log; without audit.read only sign-in and sessions',
        middlewares: ['session_web', 'csrf_guard'],
        permissions: ['audit.read.account'],
        prefix: 'admin',
    }),
]
