import { SupportChatInputSchema, SupportOpenChatInputSchema } from 'shared/schemas'
import { SupportChatResponseSchema, SupportOpenChatResponseSchema } from 'shared/responses'
import { supportWsContracts } from 'shared/contracts'

import type { WsRouteList } from '#app/routing/contract-types.js'
import { defineWsRoute } from '#app/routing/contract-route.js'
import SupportWsController from './support-ws-controller.js'

// The WS routes of the support chat (docs/adr/0006-websocket-contracts.md): each names its
// contract and its schemas here; app/routes/ws-routes.ts registers them. Every socket is
// signed in (the upgrade checks the session); the handlers read the user from the connection.
export const supportWsRoutes: WsRouteList = [
    {
        group: [
            defineWsRoute({
                contract: supportWsContracts.openChat,
                schemas: {
                    body: SupportOpenChatInputSchema,
                    response: SupportOpenChatResponseSchema,
                },
                handler: SupportWsController.openChat,
                description: 'Open support chat and trigger first greeting',
            }),
            defineWsRoute({
                contract: supportWsContracts.chat,
                schemas: { body: SupportChatInputSchema, response: SupportChatResponseSchema },
                handler: SupportWsController.chat,
                description: 'Send a message to the support agent',
            }),
        ],
        prefix: 'support',
        description: 'Support agent routes',
        rateLimit: { windowMs: 60_000, maxRequests: 60 },
    },
]
