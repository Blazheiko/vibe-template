import {
    contractRouteDefiner,
    contractWsRouteDefiner,
    mergeContractSchemas,
} from '#app/routing/contract-registry.js'
import { adminSchemas } from './admin.js'
import { authSchemas } from './auth.js'
import { mainSchemas } from './main.js'
import { mfaSchemas } from './mfa.js'
import { passkeySchemas } from './passkeys.js'
import { adminWsSchemas, supportWsSchemas } from './ws.js'

// The schemas of every route declared through a contract, by `<method> <path>` of the contract
// (docs/adr/0005-route-contracts.md). One file per group of contracts in shared/contracts; a
// file names every contract it passes to contractSchemas, or it does not compile (main.ts passes
// only the contracts routed outside app/features/main). Two contracts with one `<method> <path>`
// stop the import.
export const contractSchemaRegistry = mergeContractSchemas(
    adminSchemas,
    authSchemas,
    mainSchemas,
    mfaSchemas,
    passkeySchemas,
    adminWsSchemas,
    supportWsSchemas,
)

/**
 * The one way to declare a route of the application: its contract, its handler and its server
 * settings (middlewares, limits). The schemas come from the registry (ADR 0005).
 */
export const defineRoute = contractRouteDefiner(contractSchemaRegistry)

/** The one way to declare a WS route of the application: its contract, handler and settings. */
export const defineWsRoute = contractWsRouteDefiner(contractSchemaRegistry)
