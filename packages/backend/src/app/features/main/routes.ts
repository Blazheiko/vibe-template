import { InitResponseSchema, UpdateWsTokenResponseSchema } from 'shared/responses'
import { mainContracts as contracts } from 'shared/contracts'

import { authenticatedGroup, defineAuthenticatedRoute } from '#app/routing/contract-route.js'
import MainController from './main-controller.js'

// The app state of the signed-in user: each route names its contract and its schemas here
// (docs/adr/0005-route-contracts.md, "Схеми біля маршруту"). `ping` and `ready` of the same
// contract group are the routes of app/features/health, outside every route group.
export const mainRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: contracts.init,
            schemas: { response: InitResponseSchema },
            handler: MainController.init,
            description: 'Initialize app state',
            allowInRecovery: true,
            // Answers with a working session even to a dead session cookie.
            sessionBootstrap: true,
        }),
        defineAuthenticatedRoute({
            contract: contracts.updateWsToken,
            schemas: { response: UpdateWsTokenResponseSchema },
            handler: MainController.updateWsToken,
            description: 'Update the WebSocket token',
        }),
    ],
    description: 'Main routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'main',
})
