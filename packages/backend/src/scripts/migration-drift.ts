import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Helpers of check-migration-drift.ts, kept apart from the process work (temp
// directory, drizzle-kit run) so they can be tested on their own.

// The top-level entries of a migrations directory (one folder per migration), sorted.
export function listEntries(dir: string): string[] {
    return readdirSync(dir).sort()
}

// The entries that exist after `generate` but did not before: the migrations it wrote.
export function newEntries(before: readonly string[], after: readonly string[]): string[] {
    const known = new Set(before)
    return after.filter((name) => !known.has(name))
}

// SHA-256 over the relative path and the bytes of every file under `dir`, in a stable order,
// so any added, removed, renamed or edited file changes the hash.
export function hashTree(dir: string): string {
    const hash = createHash('sha256')
    const walk = (rel: string): void => {
        const entries = readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) =>
            a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
        )
        for (const entry of entries) {
            const path = rel === '' ? entry.name : `${rel}/${entry.name}`
            if (entry.isDirectory()) {
                hash.update(`d:${path}\0`)
                walk(path)
            } else {
                hash.update(`f:${path}\0`)
                hash.update(readFileSync(join(dir, path)))
                hash.update('\0')
            }
        }
    }
    walk('')
    return hash.digest('hex')
}

// A drizzle-kit config with no imports and no dbCredentials: `generate` compares the schema with
// the snapshots and needs no database, so the check runs without .env or a running PostgreSQL.
export function driftConfigSource(paths: {
    schema: string | readonly string[]
    out: string
}): string {
    const config = { schema: paths.schema, out: paths.out, dialect: 'postgresql' }
    return `export default ${JSON.stringify(config, null, 4)}\n`
}
