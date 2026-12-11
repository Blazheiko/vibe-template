import type { ModuleSeed } from './module-seed.js'
// @module-imports
import { supportModuleSeed } from '../../app/modules/support/seed.js'

// The seeds of the modules, run in this order before the demo accounts, in the seed's
// transaction (seed.ts). A module adds its seed at the `seed` slot, through its seed.ts.
export const moduleSeeds: readonly ModuleSeed[] = [
    // @module-slot seed
    supportModuleSeed,
]
