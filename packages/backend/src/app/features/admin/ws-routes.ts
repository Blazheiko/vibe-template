import { AdminOnlineUsersWsResponseSchema } from 'shared/responses'
import { adminWsContracts } from 'shared/contracts'

import type { WsRouteList } from '#app/routing/contract-types.js'
import { defineWsRoute } from '#app/routing/contract-route.js'
import AdminWsController from './admin-ws-controller.js'

// The WS routes of the admin channel (docs/adr/0006-websocket-contracts.md): each names its
// contract and its schemas here; app/routes/ws-routes.ts registers them.
export const adminWsRoutes: WsRouteList = [
    {
        group: [
            defineWsRoute({
                contract: adminWsContracts.subscribeOnlineUsers,
                schemas: { response: AdminOnlineUsersWsResponseSchema },
                handler: AdminWsController.subscribeOnlineUsers,
                description: 'Subscribe current admin websocket to admin online updates',
            }),
        ],
        prefix: 'admin',
        description: 'Admin websocket routes',
        middlewares: ['ws_can:users.read'],
        rateLimit: { windowMs: 60_000, maxRequests: 120 },
    },
    {
        // Leaving the admin channel opens nothing, so any socket may do it, also
        // one whose role was lowered or whose channel is paused; it is idempotent.
        group: [
            defineWsRoute({
                contract: adminWsContracts.unsubscribeOnlineUsers,
                schemas: { response: AdminOnlineUsersWsResponseSchema },
                handler: AdminWsController.unsubscribeOnlineUsers,
                description: 'Unsubscribe current websocket from admin online updates',
            }),
        ],
        prefix: 'admin',
        description: 'Leave the admin channel (no permission needed)',
        rateLimit: { windowMs: 60_000, maxRequests: 120 },
    },
]
