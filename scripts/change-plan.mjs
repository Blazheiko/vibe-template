// The change-plan mechanism of the tree tools (pnpm gen:resource, scripts/modules.mjs): a tool
// first builds a plan of every write and deletion without changing anything, refuses when the
// plan has problems, and applies it all or none. A failure half-way puts back every step taken
// (edited files get their bytes and mode back, new files and folders go, deleted ones come back); when
// putting back fails too, the error says to restore by hand. The drift check runs drizzle-kit
// against a copy of the migrations: the Drizzle schema must match its migration snapshots.
//
// Documentation: documentation/en/backend/gen-resource.md, documentation/en/backend/modules.md.

import { spawnSync } from 'node:child_process'
import {
    chmodSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// ---------------------------------------------------------------------------------------------
// The journal: every change through it can be undone

/** Every file and folder under `path`, with the bytes and mode of each file; null when absent. */
function backup(root, path) {
    const abs = join(root, path)
    if (!existsSync(abs)) return null
    const dirs = []
    const files = []
    const walk = (rel) => {
        const file = join(root, rel)
        if (statSync(file).isDirectory()) {
            dirs.push(rel)
            for (const entry of readdirSync(file)) walk(`${rel}/${entry}`)
        } else files.push([rel, readFileSync(file), statSync(file).mode & 0o7777])
    }
    walk(path)
    return { dirs, files }
}

/**
 * A record of the changes made under `root`, so they can be undone in reverse order. The first
 * state of a path is kept: a path written twice is put back as it was before the first write.
 * `track(path)` records a path an outside tool (Prettier, a copy) is about to change.
 */
export function createJournal(root) {
    const undo = []
    const seen = new Set()

    const track = (path) => {
        if (seen.has(path)) return
        seen.add(path)
        const saved = backup(root, path)
        undo.push(() => {
            rmSync(join(root, path), { recursive: true, force: true })
            if (saved === null) return
            for (const dir of saved.dirs) mkdirSync(join(root, dir), { recursive: true })
            for (const [rel, bytes, mode] of saved.files) {
                mkdirSync(dirname(join(root, rel)), { recursive: true })
                writeFileSync(join(root, rel), bytes)
                chmodSync(join(root, rel), mode)
            }
        })
    }
    /** Creates the folders of `path` that are missing; undo removes the ones it created. */
    const mkdirs = (path) => {
        const first = mkdirSync(join(root, path), { recursive: true })
        if (first !== undefined) undo.push(() => rmSync(first, { recursive: true, force: true }))
    }

    return {
        track,
        mkdirs,
        /** Writes `content` (text or bytes) at `path`, creating its folders; `mode` sets its mode. */
        write(path, content, mode) {
            mkdirs(dirname(path))
            track(path)
            writeFileSync(join(root, path), content)
            if (mode !== undefined) chmodSync(join(root, path), mode)
        },
        /** Removes the file or folder at `path`. */
        remove(path) {
            track(path)
            rmSync(join(root, path), { recursive: true, force: true })
        },
        /** Removes each folder of `dirs` (and its empty parents up to the first non-empty one). */
        removeEmptyFolders(dirs) {
            const pruned = []
            for (const start of dirs) {
                let dir = dirname(start)
                while (dir !== '.' && dir !== '' && existsSync(join(root, dir))) {
                    if (readdirSync(join(root, dir)).length > 0) break
                    rmSync(join(root, dir), { recursive: true, force: true })
                    const removed = dir
                    undo.push(() => mkdirSync(join(root, removed), { recursive: true }))
                    pruned.push(removed)
                    dir = dirname(dir)
                }
            }
            return pruned
        },
        /** Puts back every change in reverse order; throws the first failure. */
        undo() {
            for (const step of undo.splice(0).reverse()) step()
            seen.clear()
        },
    }
}

/** The message of an error, or the value itself. */
const messageOf = (error) => (error instanceof Error ? error.message : String(error))

/**
 * Undoes `journal` after `error` and throws: `<label> failed and was undone: …`, or, when putting
 * back fails too, an AggregateError naming the manual recovery (git status, git checkout, git
 * clean). `rethrow: true` throws `error` itself once the tree is put back.
 */
export function undoAndThrow(journal, error, label, { rethrow = false } = {}) {
    try {
        journal.undo()
    } catch (restoreError) {
        throw new AggregateError(
            [error, restoreError],
            `${label} failed, and putting the tree back failed too: inspect git ` +
                'status and restore by hand (git checkout, git clean)',
            { cause: restoreError },
        )
    }
    if (rethrow) throw error
    throw new Error(`${label} failed and was undone: ${messageOf(error)}`, { cause: error })
}

/**
 * Applies a checked plan under `root`: `writes` ({ path, text } or { path, bytes }, with an
 * optional `mode`: a new or a changed file), then `deletes` (files or folders), then `prune`
 * (folders to remove when they are left empty; their empty parents go too). `deletesFirst` runs
 * the deletes and the pruning before the writes, for a plan that replaces a tree (a file where a
 * folder was). All or none: a failure undoes every step taken and throws (undoAndThrow). `faultAt`
 * throws before that step: the test of the undo. Each write, each deletion and the pruning are one
 * step each.
 */
export function applyPlan(root, plan, { label, faultAt, deletesFirst = false } = {}) {
    const journal = createJournal(root)
    let step = 0
    const next = () => {
        if (step++ === faultAt) throw new Error(`fault injected at step ${String(faultAt)}`)
    }
    const writes = () => {
        for (const write of plan.writes ?? []) {
            next()
            journal.write(write.path, write.bytes ?? write.text, write.mode)
        }
    }
    try {
        if (!deletesFirst) writes()
        for (const path of plan.deletes ?? []) {
            next()
            journal.remove(path)
        }
        next()
        journal.removeEmptyFolders(plan.prune ?? [])
        if (deletesFirst) writes()
    } catch (error) {
        undoAndThrow(journal, error, label)
    }
}

// ---------------------------------------------------------------------------------------------
// The drift check: drizzle-kit against a copy of the migrations

const BACKEND = 'packages/backend/src'

/** Only what a Node process needs: no database settings reach drizzle-kit (as the drift check). */
function minimalEnv() {
    const env = { NO_COLOR: '1' }
    for (const key of ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT']) {
        if (process.env[key] !== undefined) env[key] = process.env[key]
    }
    return env
}

const GENERATE_TIMEOUT_MS = 300_000

/**
 * The real `drizzle-kit generate` of `root`: `run({ schema, out, name, custom })` writes the
 * migrations of the schema into `out` through a config without database settings (as
 * check-migration-drift.ts does): no .env and no running PostgreSQL. `custom` writes an empty
 * migration (`--custom`). Answers like spawnSync. Tests pass their own `run`.
 */
export function drizzleKitOf(root, log) {
    const backend = join(root, 'packages/backend')
    const bin = join(backend, 'node_modules/drizzle-kit/bin.cjs')
    let built = false
    return ({ schema, out, name, custom = false }) => {
        if (!built && !existsSync(join(root, 'packages/shared/dist/index.js'))) {
            log('Building shared: drizzle-kit loads the schema, which imports its dist/.')
            const build = spawnSync('pnpm', ['--filter', 'shared', 'build'], {
                cwd: root,
                stdio: 'inherit',
            })
            if (build.status !== 0) throw new Error('pnpm --filter shared build failed')
        }
        built = true
        const work = mkdtempSync(join(tmpdir(), 'gen-resource-config-'))
        try {
            const config = join(work, 'drizzle.config.mjs')
            const settings = { schema, out, dialect: 'postgresql' }
            writeFileSync(config, `export default ${JSON.stringify(settings, null, 4)}\n`)
            const args = [bin, 'generate', '--config', config]
            if (name !== undefined) args.push('--name', name)
            if (custom) args.push('--custom')
            // stdin closed: a question drizzle-kit would ask (a rename) fails instead of hanging.
            return spawnSync(process.execPath, args, {
                cwd: backend,
                env: minimalEnv(),
                stdio: ['ignore', 'pipe', 'pipe'],
                encoding: 'utf8',
                timeout: GENERATE_TIMEOUT_MS,
            })
        } finally {
            rmSync(work, { recursive: true, force: true })
        }
    }
}

/**
 * The schema of `root` as drizzle.config.ts names it: the base tables and the tables of each
 * installed module (database/modules/<name>.ts, a glob drizzle-kit expands).
 */
export const schemaPathsOf = (root) => [
    join(root, `${BACKEND}/database/schema.ts`),
    join(root, `${BACKEND}/database/modules/*.ts`),
]

/**
 * Runs `kit` against a temporary copy of the migrations of `root`, so the real folder is never
 * written. Answers the run and the folders it added, with their migration.sql.
 */
export function generateIntoCopy(root, kit, name) {
    const p = `${BACKEND}/drizzle/migrations`
    const work = mkdtempSync(join(tmpdir(), 'gen-resource-'))
    const out = join(work, 'migrations')
    cpSync(join(root, p), out, { recursive: true })
    const before = new Set(readdirSync(out))
    let run
    try {
        run = kit({ schema: schemaPathsOf(root), out, name })
    } catch (error) {
        rmSync(work, { recursive: true, force: true })
        throw error
    }
    const added = readdirSync(out)
        .filter((entry) => !before.has(entry))
        .map((entry) => {
            const sql = join(out, entry, 'migration.sql')
            return { name: entry, sql: existsSync(sql) ? readFileSync(sql, 'utf8') : '' }
        })
    return { run, added, out, cleanup: () => rmSync(work, { recursive: true, force: true }) }
}

/** Why a spawnSync-like run failed, with its output; null when it passed. */
export const runFailure = (run) =>
    run.error !== undefined || run.status !== 0
        ? `${run.error?.message ?? `exit code ${String(run.status ?? run.signal)}`}:\n${run.stdout ?? ''}\n${run.stderr ?? ''}`
        : null

/**
 * The drift of `root`: the migrations drizzle-kit would write for the schema changes no migration
 * holds (`added`, empty when none) and why the run failed (`failure`, null when it passed). Reads
 * only: drizzle-kit writes into a temporary copy.
 */
export function driftOf(root, kit) {
    const { run, added, cleanup } = generateIntoCopy(root, kit, undefined)
    try {
        return { added, failure: runFailure(run) }
    } finally {
        cleanup()
    }
}
