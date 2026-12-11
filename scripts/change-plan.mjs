// The change-plan mechanism of the tree tools (pnpm gen:resource, scripts/modules.mjs): a tool
// first builds a plan of every write and deletion without changing anything, refuses when the
// plan has problems (a path it cannot write among them), and applies it all or none. A failure
// half-way puts back every step taken (edited files get their bytes and mode back, new files and
// folders go, deleted ones come back); a step that cannot be put back does not stop the others,
// and the error lists each one with the way to restore by hand. The drift check runs drizzle-kit
// against a copy of the migrations: the Drizzle schema must match its migration snapshots.
//
// Documentation: documentation/en/backend/gen-resource.md, documentation/en/backend/modules.md.

import { spawnSync } from 'node:child_process'
import {
    accessSync,
    chmodSync,
    constants,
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

/** Whether the file at `path` still has the bytes and mode `saved` holds: nothing to put back. */
function unchanged(root, path, saved) {
    if (saved === null || saved.dirs.length > 0 || saved.files.length !== 1) return false
    const file = join(root, path)
    try {
        const stat = statSync(file)
        const [, bytes, mode] = saved.files[0]
        return stat.isFile() && (stat.mode & 0o7777) === mode && readFileSync(file).equals(bytes)
    } catch {
        return false
    }
}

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
            if (unchanged(root, path, saved)) return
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
        /**
         * Puts back every change in reverse order. A step that fails does not stop the rest: the
         * failures are thrown together at the end (an AggregateError).
         */
        undo() {
            const failures = []
            for (const step of undo.splice(0).reverse()) {
                try {
                    step()
                } catch (error) {
                    failures.push(error)
                }
            }
            seen.clear()
            if (failures.length > 0) {
                throw new AggregateError(failures, `${String(failures.length)} undo step(s) failed`)
            }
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
        const failures =
            restoreError instanceof AggregateError ? restoreError.errors : [restoreError]
        throw new AggregateError(
            [error, ...failures],
            `${label} failed (${messageOf(error)}), and putting the tree back failed too for ` +
                `${String(failures.length)} step(s); every other step was put back:\n  ` +
                `${failures.map(messageOf).join('\n  ')}\nInspect git status and restore ` +
                'those by hand (git checkout, git clean)',
            { cause: restoreError },
        )
    }
    if (rethrow) throw error
    throw new Error(`${label} failed and was undone: ${messageOf(error)}`, { cause: error })
}

/** The folder a new path lands in: `path` itself or its nearest ancestor that exists. */
function existingAncestor(root, path) {
    let at = path
    while (at !== '.' && at !== '' && !existsSync(join(root, at))) at = dirname(at)
    return at === '' ? '.' : at
}

const canWrite = (file, mode) => {
    try {
        accessSync(file, mode)
        return true
    } catch {
        return false
    }
}

/**
 * The paths of `plan` the process cannot change under `root`, each with why: a folder a write
 * creates in or a deletion removes from must be writable (and searchable), a file a write replaces
 * must be writable, and so must every folder inside a deleted one. Empty when the plan can be
 * applied (and put back).
 */
export function unwritablePaths(root, plan) {
    const problems = new Set()
    const folder = (rel) => {
        if (!canWrite(join(root, rel), constants.W_OK | constants.X_OK))
            problems.add(`${rel === '.' ? root : rel}/: the folder is not writable`)
    }
    const deleted = (rel) => {
        const file = join(root, rel)
        if (!existsSync(file)) return
        folder(dirname(rel) === '' ? '.' : dirname(rel))
        if (!statSync(file).isDirectory()) return
        folder(rel)
        for (const entry of readdirSync(file, { withFileTypes: true }))
            if (entry.isDirectory()) deleted(`${rel}/${entry.name}`)
    }
    for (const write of plan.writes ?? []) {
        const file = join(root, write.path)
        if (existsSync(file)) {
            if (!canWrite(file, constants.W_OK))
                problems.add(`${write.path}: the file is not writable`)
            folder(dirname(write.path) === '' ? '.' : dirname(write.path))
        } else folder(existingAncestor(root, dirname(write.path)))
    }
    for (const path of plan.deletes ?? []) deleted(path)
    return [...problems].sort()
}

/**
 * Applies a checked plan under `root`: `writes` ({ path, text } or { path, bytes }, with an
 * optional `mode`: a new or a changed file), then `deletes` (files or folders), then `prune`
 * (folders to remove when they are left empty; their empty parents go too). `deletesFirst` runs
 * the deletes and the pruning before the writes, for a plan that replaces a tree (a file where a
 * folder was). A plan with paths the process cannot change (unwritablePaths) is refused before the
 * first step; `preflight: false` skips that check (the test of the undo after a refusal of the file
 * system). All or none: a failure undoes every step taken and throws (undoAndThrow). `faultAt`
 * throws before that step: the test of the undo. Each write, each deletion and the pruning are one
 * step each.
 */
export function applyPlan(
    root,
    plan,
    { label, faultAt, deletesFirst = false, preflight = true } = {},
) {
    if (preflight) {
        const blocked = unwritablePaths(root, plan)
        if (blocked.length > 0) {
            throw new Error(
                `${label} changed nothing: these paths cannot be changed (permissions):\n  ` +
                    `${blocked.join('\n  ')}\nFix the permissions, then run the command again.`,
            )
        }
    }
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
