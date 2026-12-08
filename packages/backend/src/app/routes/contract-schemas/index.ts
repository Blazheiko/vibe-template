import { contractWsRouteDefiner, mergeContractSchemas } from '#app/routing/contract-registry.js'
import { adminWsSchemas, supportWsSchemas } from './ws.js'

// The schemas of the WS routes, by `ws <event>` of their contract (docs/adr/0006-websocket-contracts.md):
// one file per group of WS contracts in shared/contracts; a file names every contract it passes
// to contractSchemas, or it does not compile. Two contracts with one event stop the import.
// HTTP routes name their schemas next to the route (`defineRoute` of app/routing/contract-route.ts)
// and have no entry here; the WS routes move to the same form in Ф2 step 4
// (docs/plan/template-simplification-plan.md).
export const contractSchemaRegistry = mergeContractSchemas(adminWsSchemas, supportWsSchemas)

/** The one way to declare a WS route of the application: its contract, handler and settings. */
export const defineWsRoute = contractWsRouteDefiner(contractSchemaRegistry)
