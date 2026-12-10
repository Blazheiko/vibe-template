// Checks of the feature folders of shared (src/features/<name>/), as functions the tests run on
// the real package and on literal fixtures: the committed tree may have no feature folder yet.
import { existsSync, readdirSync } from 'node:fs'

/**
 * The modules a compiled module loads at run time: `import … from`, `export … from` and a bare
 * `import '…'`. Type-only forms are left out (`import type`, `export type`): they load nothing.
 */
export function runtimeImports(source) {
    const found = []
    for (const m of source.matchAll(
        /^(?:import|export)\b(?!\s+type\b)[^;]*?\bfrom\s*'([^']+)'/gm,
    )) {
        found.push(m[1])
    }
    for (const m of source.matchAll(/^import\s*'([^']+)'/gm)) found.push(m[1])
    return found
}

/** The one module a feature contract may load: the contract helper. */
export const CONTRACT_HELPER = '../../contracts/core.js'

/** Why the compiled contract of a feature is not safe for the browser; empty when it is. */
export function contractImportProblems(source) {
    return runtimeImports(source)
        .filter((specifier) => specifier !== CONTRACT_HELPER)
        .map((specifier) => `loads ${specifier} at run time`)
}

/** The feature folders of `dir` (a URL ending in `/`) without a contract.ts. */
export function foldersWithoutContract(dir) {
    if (!existsSync(dir)) return []
    return readdirSync(dir).filter((name) => !existsSync(new URL(`${name}/contract.ts`, dir)))
}
