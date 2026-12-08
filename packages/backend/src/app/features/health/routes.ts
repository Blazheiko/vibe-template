import { PingResponseSchema, ReadyResponseSchema } from 'shared/responses'
import { mainContracts as contracts } from 'shared/contracts'

import type { HttpRouteList } from '#app/routing/contract-registry.js'
import { defineRoute } from '#app/routing/contract-route.js'
import HealthController from './health-controller.js'

// Liveness and readiness probes (docs/adr/0005-route-contracts.md, "Схеми біля маршруту"): no
// group, no session, no CSRF, no rate limit; an orchestrator polls them without a cookie.
export const healthRoutes: HttpRouteList = [
    defineRoute({
        contract: contracts.ping,
        schemas: { response: PingResponseSchema },
        handler: HealthController.ping,
        description: 'Ping',
    }),
    defineRoute({
        contract: contracts.ready,
        schemas: { response: ReadyResponseSchema },
        handler: HealthController.ready,
        description: 'Readiness: 200 when PostgreSQL and Redis answer, 503 otherwise',
    }),
]
