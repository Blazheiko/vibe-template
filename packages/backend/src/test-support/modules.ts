import { existsSync } from 'node:fs'

import {
    adminContracts,
    knowledgeBaseContracts,
    promptContracts,
    supportContracts,
    supportWsContracts,
} from 'shared/contracts'

// The modules of this tree (modules/<name>/module.json, documentation/backend/modules.md) for the
// base tests that list the whole application: routes, jobs, env checks. A project made by
// `make new-project` keeps the manifests of its installed modules only.

/** Whether the module `name` is in this tree: its manifest is. */
export const moduleInstalled = (name: string): boolean =>
    existsSync(new URL(`../../../../modules/${name}/module.json`, import.meta.url))

/**
 * The shared contracts each module routes. They stay in shared when the module is not installed
 * (its manifest names them under inBase), so the route tests leave those out.
 */
const MODULE_CONTRACTS: Readonly<Record<string, readonly { method: string; path: string }[]>> = {
    ai: [...Object.values(promptContracts), adminContracts.textUsage, adminContracts.usageStats],
    support: [
        ...Object.values(supportContracts),
        ...Object.values(knowledgeBaseContracts),
        ...Object.values(supportWsContracts),
    ],
}

/** The `<method> <path>` of every contract of a module this tree does not have. */
export const absentModuleContractKeys = (): string[] =>
    Object.entries(MODULE_CONTRACTS)
        .filter(([name]) => !moduleInstalled(name))
        .flatMap(([, contracts]) => contracts.map((c) => `${c.method} ${c.path}`))
