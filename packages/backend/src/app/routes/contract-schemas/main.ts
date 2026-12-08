import * as ResponseSchemas from 'shared/responses'
import { mainContracts } from 'shared/contracts'
import { contractSchemas } from '#app/routing/contract-registry.js'

// `ping` and `ready` only: they sit outside every route group. `init` and `updateWsToken` are
// routes of app/features/main, which name their schemas next to the route.
export const mainSchemas = contractSchemas(
    { ping: mainContracts.ping, ready: mainContracts.ready },
    {
        ping: { response: ResponseSchemas.PingResponseSchema },
        ready: { response: ResponseSchemas.ReadyResponseSchema },
    },
)
