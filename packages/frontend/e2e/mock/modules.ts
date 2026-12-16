import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The modules of this tree (modules/<name>/module.json), for the specs of the base that look at
// what a module adds: a page, a section, a palette. A project made by `make new-project` keeps the
// manifests of its installed modules only, so a spec asks here instead of assuming `full`.

const MODULES_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../modules')

/** Whether the module `name` is in this tree: its manifest is. */
export const moduleInstalled = (name: string): boolean =>
    existsSync(join(MODULES_DIR, name, 'module.json'))

/**
 * The reason of a `test.skip(!moduleInstalled(name), notInstalled(name, why))`. A reason made by a
 * call, not a literal, is what the lint rule reads as a conditional skip.
 */
export const notInstalled = (name: string, why: string): string =>
    `the ${name} module is not installed: ${why}`
