import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { driftConfigSource, hashTree, listEntries, newEntries } from './migration-drift.js'

// Checks that src/database/schema.ts (with the module tables of src/database/modules/) matches
// the migration snapshots:
//
//   pnpm --filter backend db:check-drift      (make check-migration-drift, part of make check)
//
// `drizzle-kit generate` runs against a temporary copy of src/drizzle/migrations with a temporary
// config, so the working tree is never written: drizzle.config.ts has `out` pointing at the real
// directory and reads the database settings. A new migration folder in the copy means the schema
// changed without a migration; its SQL is printed and the exit code is 1. The real directory is
// hashed before and after as a guard. Only the declarative schema is compared: hand-written SQL in
// migrations (triggers, functions) is invisible to `generate` and stays covered by the PG suite.
// Needs no database and no .env.

const GENERATE_TIMEOUT_MS = 120_000

const backendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
// The base schema and the tables of each installed module, as drizzle.config.ts names them.
const schemaPaths = [
    join(backendRoot, 'src/database/schema.ts'),
    join(backendRoot, 'src/database/modules/*.ts'),
]
const migrationsDir = join(backendRoot, 'src/drizzle/migrations')
const drizzleKitBin = join(backendRoot, 'node_modules/drizzle-kit/bin.cjs')

// Only what a Node process needs: no database settings reach drizzle-kit.
function minimalEnv(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { NO_COLOR: '1' }
    for (const key of ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT']) {
        const value = process.env[key]
        if (value !== undefined) env[key] = value
    }
    return env
}

function check(workDir: string): number {
    const out = join(workDir, 'migrations')
    const config = join(workDir, 'drizzle.config.mjs')
    cpSync(migrationsDir, out, { recursive: true })
    writeFileSync(config, driftConfigSource({ schema: schemaPaths, out }))
    const before = listEntries(out)

    // stdin is closed: a change drizzle-kit would ask about (a rename) fails instead of hanging.
    const run = spawnSync(process.execPath, [drizzleKitBin, 'generate', '--config', config], {
        cwd: backendRoot,
        env: minimalEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8',
        timeout: GENERATE_TIMEOUT_MS,
    })

    const added = newEntries(before, listEntries(out))
    if (added.length > 0) {
        console.error('Schema drift: src/database/schema.ts differs from the migration snapshots.')
        console.error('drizzle-kit generate would add:\n')
        for (const name of added) {
            const sqlFile = join(out, name, 'migration.sql')
            console.error(`-- ${name}/migration.sql`)
            console.error(
                existsSync(sqlFile) ? readFileSync(sqlFile, 'utf8') : '(no migration.sql)',
            )
        }
        console.error('Add the migration: make db-generate (pnpm --filter backend db:generate).')
        return 1
    }
    if (run.error !== undefined || run.status !== 0) {
        const reason = run.error?.message ?? `exit code ${String(run.status ?? run.signal)}`
        console.error(`drizzle-kit generate failed (${reason}):`)
        console.error(run.stdout)
        console.error(run.stderr)
        console.error(
            'A rename or another change drizzle-kit asks about also lands here: run make db-generate.',
        )
        return 1
    }
    console.log('No schema drift: schema.ts matches the migration snapshots.')
    return 0
}

function main(): number {
    if (!existsSync(drizzleKitBin)) {
        console.error(`drizzle-kit not found at ${drizzleKitBin}; run pnpm install.`)
        return 1
    }
    const hashBefore = hashTree(migrationsDir)
    const workDir = mkdtempSync(join(tmpdir(), 'migration-drift-'))
    let code: number
    try {
        code = check(workDir)
    } finally {
        rmSync(workDir, { recursive: true, force: true })
    }
    if (hashTree(migrationsDir) !== hashBefore) {
        console.error('src/drizzle/migrations changed during the check; inspect git status.')
        return 1
    }
    return code
}

// Signal events wait for the synchronous run to end, so the finally block above removes the temp
// copy; the child gets the signal too, spawnSync returns, and the handler sets the exit code.
const onSignal = (): void => {
    process.exitCode = 130
}
process.once('SIGINT', onSignal)
process.once('SIGTERM', onSignal)

process.exitCode = main()
