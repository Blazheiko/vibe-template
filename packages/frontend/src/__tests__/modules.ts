import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The modules of this tree (modules/<name>/module.json) for the base tests that list what every
// module adds to the menu, the router or the admin pages. A project made by `make new-project`
// keeps the manifests of its installed modules only.

const MODULES_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../modules')

/** Whether the module `name` is in this tree: its manifest is. */
export const moduleInstalled = (name: string): boolean =>
    existsSync(join(MODULES_DIR, name, 'module.json'))
