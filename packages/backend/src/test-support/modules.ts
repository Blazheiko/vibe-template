import { existsSync } from 'node:fs'
import { it } from 'vitest'

import {
    adminContracts,
    authContracts,
    knowledgeBaseContracts,
    oauthContracts,
    pushSubscriptionContracts,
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
    oauth: [
        ...Object.values(oauthContracts),
        authContracts.signInMethods,
        authContracts.unlinkSignInMethod,
    ],
    push: Object.values(pushSubscriptionContracts),
}

/** The `<method> <path>` of every contract of a module this tree does not have. */
export const absentModuleContractKeys = (): string[] =>
    Object.entries(MODULE_CONTRACTS)
        .filter(([name]) => !moduleInstalled(name))
        .flatMap(([, contracts]) => contracts.map((c) => `${c.method} ${c.path}`))

/**
 * `it` for a case of a base test that goes through a module (an OAuth start in a session test):
 * defined only when the module is installed, so a project without the module has no such case
 * and none is skipped. The case loads the module's files with importModuleFile.
 */
export const itWithModule = (name: string): typeof it =>
    moduleInstalled(name) ? it : (NO_CASE as unknown as typeof it)

/** `it` and `it.each` that define nothing. */
const NO_CASE = Object.assign(() => undefined, { each: () => () => undefined })

/**
 * A file of a module, loaded by a case of itWithModule: a specifier the typecheck of a project
 * without the module does not resolve, so the caller states the shape it uses.
 */
export const importModuleFile = <T>(specifier: string): Promise<T> =>
    import(/* @vite-ignore */ specifier) as Promise<T>
