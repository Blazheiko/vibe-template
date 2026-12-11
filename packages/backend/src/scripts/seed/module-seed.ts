import type { NodePgDatabase } from 'drizzle-orm/node-postgres'

// The seed of a module (app/modules/<name>/seed.ts), registered at the `seed` slot of
// module-seeds.ts. It writes the module's reference data in the seed's transaction and must be
// idempotent: a second run inserts nothing and changes no existing row.

/** The seed's transaction, as a module seed may use it. */
export type ModuleSeedDb = Pick<NodePgDatabase, 'insert' | 'select' | 'execute'>

export type ModuleSeedOutcome =
    { status: 'inserted' } | { status: 'skipped'; reason: 'already_exists' }

/** One line of the seed report: `<label>: inserted` or `<label>: skipped (<reason>)`. */
export interface ModuleSeedLine {
    readonly label: string
    readonly outcome: ModuleSeedOutcome
}

export interface ModuleSeed {
    readonly module: string
    run(db: ModuleSeedDb): Promise<ModuleSeedLine[]>
}
