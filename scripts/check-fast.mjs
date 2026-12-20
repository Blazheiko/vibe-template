// `make check-fast`: the inner-loop subset of `make check` for what changed on this branch.
// Formatting and lint of the changed files, typecheck and unit tests of the changed packages (a
// change to `shared` checks every package that imports it), and the repository checks whose
// inputs changed. Leaves out what needs a frontend build (bundle graph, cold start) and the docs
// build. `make check` stays the gate before a PR.
//
// Changed = committed since the merge base with the base, staged (even when undone in the working
// tree), unstaged, untracked and deleted files. The base: BASE when set, else origin/dev, else the remote's default branch (origin/HEAD).
// A change to a workspace-wide input (root package.json, lockfile, tsconfig, .nvmrc) checks every
// package; a change to an ESLint or Prettier config (or eslint-suppressions.json) runs the full lint
// or format check.
//
// Usage: node scripts/check-fast.mjs [--dry-run]   (BASE=<ref> to compare with another ref)
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const FORMATTED = /\.(ts|tsx|js|mjs|vue|json|md|css)$/
const LINTED = /\.(ts|tsx|js|mjs|cjs|vue)$/
const SHARED_DEPENDENTS = ['backend', 'frontend', 'landing']
const PACKAGES = ['shared', ...SHARED_DEPENDENTS, 'documentation']
/** Root files every package's typecheck and tests depend on. */
const WORKSPACE_INPUTS = new Set([
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'tsconfig.base.json',
    'tsconfig.json',
    '.nvmrc',
])
const LINT_CONFIG =
    /(^|\/)eslint\.config\.[cm]?[jt]s$|^scripts\/eslint-rules\/|^eslint-suppressions\.json$/
const FORMAT_CONFIG = /^\.prettier(rc[^/]*|ignore)$/

/**
 * The workspace package whose typecheck and tests a path can affect, or null: a root file, a
 * Markdown page or an env template (they are checked by format and the repository checks).
 */
export function packageOf(path) {
    if (/\.md$/.test(path) || /(^|\/)\.env[^/]*$/.test(path)) return null
    const match = /^packages\/([^/]+)\//.exec(path)
    if (match !== null) return PACKAGES.includes(match[1]) ? match[1] : null
    return path.startsWith('documentation/') ? 'documentation' : null
}

/**
 * The steps for the changed paths (repository-relative). `existing` are files that are there;
 * `deleted` are gone: they choose packages and checks, but are not formatted or linted.
 * Each step: { name, command: [program, ...args] }.
 */
export function planChecks(existing, deleted = []) {
    const steps = []
    const all = [...existing, ...deleted]
    const wholeWorkspace = all.some((p) => WORKSPACE_INPUTS.has(p))
    const fullLint = all.some((p) => LINT_CONFIG.test(p))
    const fullFormat = all.some((p) => FORMAT_CONFIG.test(p))
    const formatted = existing.filter((p) => FORMATTED.test(p))
    const linted = existing.filter((p) => LINTED.test(p))
    const packages = new Set(all.map(packageOf).filter((p) => p !== null))
    if (wholeWorkspace) for (const pkg of PACKAGES) packages.add(pkg)
    const sharedChanged = packages.has('shared')
    if (sharedChanged) for (const dependent of SHARED_DEPENDENTS) packages.add(dependent)
    const ordered = PACKAGES.filter((p) => packages.has(p))

    if (all.includes('Makefile')) {
        steps.push({ name: 'Makefile', command: ['node', 'scripts/verify-makefile.mjs'] })
    }
    if (
        all.some(
            (p) => /^docker-compose[^/]*\.yml$/.test(p) || p === 'packages/backend/.env.example',
        )
    ) {
        steps.push({ name: 'compose', command: ['node', 'scripts/verify-compose.mjs'] })
    }
    // A skill names paths of the whole tree (a deleted file may be one of them), make targets,
    // pnpm scripts and the sidebar groups of the docs config.
    const skillInputs = (p) =>
        p.startsWith('.claude/skills/') ||
        p === 'Makefile' ||
        /^(packages\/[^/]+\/)?package\.json$/.test(p) ||
        p === 'documentation/.vitepress/config.ts'
    if (deleted.length > 0 || all.some(skillInputs)) {
        steps.push({ name: 'skills', command: ['node', 'scripts/verify-skills.mjs'] })
    }
    if (fullFormat) {
        steps.push({ name: 'format', command: ['pnpm', 'format:check'] })
    } else if (formatted.length > 0) {
        steps.push({
            name: 'format',
            command: ['pnpm', 'exec', 'prettier', '--check', ...formatted],
        })
    }
    // Typecheck and tests of the dependents read shared from dist/.
    if (sharedChanged) steps.push({ name: 'build shared', command: ['pnpm', 'build:shared'] })
    if (fullLint) {
        steps.push({ name: 'lint', command: ['pnpm', 'lint'] })
    } else if (linted.length > 0) {
        steps.push({ name: 'lint', command: ['pnpm', 'exec', 'eslint', ...linted] })
    }
    for (const pkg of ordered) {
        steps.push({ name: `typecheck ${pkg}`, command: ['pnpm', '--filter', pkg, 'typecheck'] })
    }
    if (all.some((p) => /^packages\/backend\/src\/(database|drizzle)\//.test(p))) {
        steps.push({ name: 'migration drift', command: ['pnpm', 'check:migration-drift'] })
    }
    for (const pkg of ordered) {
        steps.push({ name: `test ${pkg}`, command: ['pnpm', '--filter', pkg, 'test'] })
    }
    if (wholeWorkspace || all.some((p) => p.startsWith('scripts/'))) {
        steps.push({ name: 'test scripts', command: ['pnpm', 'test:scripts'] })
    }
    return steps
}

/** NUL-separated git output (`-z`): paths come raw, without quoting of non-ASCII names. */
export function splitNul(output) {
    return output.split('\0').filter((part) => part !== '')
}

/**
 * `git diff --name-status -z --no-renames` output: [{ status, path }]. The status letter comes
 * first, then the path, each NUL-terminated.
 */
export function parseNameStatus(output) {
    const parts = splitNul(output)
    const changes = []
    for (let i = 0; i + 1 < parts.length; i += 2)
        changes.push({ status: parts[i], path: parts[i + 1] })
    return changes
}

/**
 * The ref to compare with: BASE when set; else origin/dev (this template's integration branch);
 * else the remote's default branch (origin/HEAD); else null, and the caller asks for BASE.
 */
export function chooseBase({ envBase, exists, originHead }) {
    if (envBase) return envBase
    if (exists('origin/dev')) return 'origin/dev'
    if (originHead && exists(originHead)) return originHead
    return null
}

const git = (args, encoding = 'utf8') => {
    const result = spawnSync('git', args, { encoding })
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.trim()}`)
    return result.stdout
}

const refExists = (ref) =>
    spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).status === 0

/** The default branch of `origin` as a ref (`origin/main`), or null. */
function originHead() {
    const result = spawnSync('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], {
        encoding: 'utf8',
    })
    return result.status === 0 ? result.stdout.trim() : null
}

/**
 * Changed paths against the merge base with `base`: the union of the commits since it
 * (merge base → HEAD), the index (HEAD → index), the working tree (index → files) and untracked
 * files. A change staged and then undone in the working tree still counts: the commit would
 * carry it. A path missing from the working tree counts as deleted.
 */
export function changedPaths(base) {
    const mergeBase = git(['merge-base', 'HEAD', base]).trim()
    const diff = (...args) =>
        parseNameStatus(git(['diff', '--name-status', '-z', '--no-renames', ...args]))
    const paths = new Set(
        [...diff(mergeBase, 'HEAD'), ...diff('--cached'), ...diff()].map((change) => change.path),
    )
    for (const path of splitNul(git(['ls-files', '-z', '--others', '--exclude-standard']))) {
        paths.add(path)
    }
    const existing = []
    const deleted = []
    for (const path of [...paths].sort()) (existsSync(path) ? existing : deleted).push(path)
    return { existing, deleted }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    process.chdir(fileURLToPath(new URL('..', import.meta.url)))
    const base = chooseBase({
        envBase: process.env.BASE,
        exists: refExists,
        originHead: originHead(),
    })
    if (base === null) {
        console.error(
            'check-fast: no base to compare with (neither origin/dev nor origin/HEAD exists). ' +
                'Set one: make check-fast BASE=<branch or commit>',
        )
        process.exit(2)
    }
    const { existing, deleted } = changedPaths(base)
    const steps = planChecks(existing, deleted)
    console.log(
        `check-fast: ${existing.length + deleted.length} changed file(s) since ${base}` +
            `${deleted.length > 0 ? ` (${deleted.length} deleted)` : ''}, ${steps.length} step(s)`,
    )
    if (process.argv.includes('--dry-run')) {
        for (const step of steps)
            console.log(
                `  ${step.name}: ${step.command.slice(0, 6).join(' ')}${step.command.length > 6 ? ' …' : ''}`,
            )
        process.exit(0)
    }
    for (const step of steps) {
        console.log(`\n▶ ${step.name}`)
        const result = spawnSync(step.command[0], step.command.slice(1), { stdio: 'inherit' })
        if (result.status !== 0) {
            console.error(`\ncheck-fast: "${step.name}" failed. Run make check before the PR.`)
            process.exit(result.status ?? 1)
        }
    }
    console.log(
        '\ncheck-fast: passed. make check (bundle graph, cold start, every package) is the gate before a PR.',
    )
}
