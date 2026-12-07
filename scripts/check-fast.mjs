// `make check-fast`: the inner-loop subset of `make check` for what changed on this branch.
// Formatting and lint of the changed files, typecheck and unit tests of the changed packages (a
// change to `shared` checks every package that imports it), and the repository checks whose
// inputs changed. Leaves out what needs a frontend build (bundle graph, cold start) and the docs
// build. `make check` stays the gate before a PR.
//
// Changed = committed since the merge base with BASE (default origin/dev), staged, unstaged and
// untracked files.
//
// Usage: node scripts/check-fast.mjs [--dry-run]   (BASE=<ref> to compare with another ref)
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const FORMATTED = /\.(ts|tsx|js|mjs|vue|json|md|css)$/
const LINTED = /\.(ts|tsx|js|mjs|cjs|vue)$/
const SHARED_DEPENDENTS = ['backend', 'frontend', 'landing', 'api-playground']
const PACKAGES = ['shared', ...SHARED_DEPENDENTS, 'documentation']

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
 * The steps for a list of changed paths (repository-relative, existing files only).
 * Each step: { name, command: [program, ...args] }.
 */
export function planChecks(paths) {
    const steps = []
    const formatted = paths.filter((p) => FORMATTED.test(p))
    const linted = paths.filter((p) => LINTED.test(p))
    const packages = new Set(paths.map(packageOf).filter((p) => p !== null))
    const sharedChanged = packages.has('shared')
    if (sharedChanged) for (const dependent of SHARED_DEPENDENTS) packages.add(dependent)
    const ordered = PACKAGES.filter((p) => packages.has(p))

    if (paths.includes('Makefile')) {
        steps.push({ name: 'Makefile', command: ['node', 'scripts/verify-makefile.mjs'] })
    }
    if (
        paths.some(
            (p) => /^docker-compose[^/]*\.yml$/.test(p) || p === 'packages/backend/.env.example',
        )
    ) {
        steps.push({ name: 'compose', command: ['node', 'scripts/verify-compose.mjs'] })
    }
    if (formatted.length > 0) {
        steps.push({
            name: 'format',
            command: ['pnpm', 'exec', 'prettier', '--check', ...formatted],
        })
    }
    // Typecheck and tests of the dependents read shared from dist/.
    if (sharedChanged) steps.push({ name: 'build shared', command: ['pnpm', 'build:shared'] })
    if (linted.length > 0) {
        steps.push({ name: 'lint', command: ['pnpm', 'exec', 'eslint', ...linted] })
    }
    for (const pkg of ordered) {
        steps.push({ name: `typecheck ${pkg}`, command: ['pnpm', '--filter', pkg, 'typecheck'] })
    }
    if (paths.some((p) => /^packages\/backend\/src\/(database|drizzle)\//.test(p))) {
        steps.push({ name: 'migration drift', command: ['pnpm', 'check:migration-drift'] })
    }
    for (const pkg of ordered) {
        steps.push({ name: `test ${pkg}`, command: ['pnpm', '--filter', pkg, 'test'] })
    }
    if (paths.some((p) => p.startsWith('scripts/'))) {
        steps.push({ name: 'test scripts', command: ['pnpm', 'test:scripts'] })
    }
    return steps
}

const git = (...args) => {
    const result = spawnSync('git', args, { encoding: 'utf8' })
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.trim()}`)
    return result.stdout.split('\n').filter(Boolean)
}

/** Changed paths of the working tree against the merge base with `base`, existing files only. */
export function changedPaths(base) {
    const [mergeBase] = git('merge-base', 'HEAD', base)
    const paths = new Set([
        ...git('diff', '--name-only', mergeBase),
        ...git('ls-files', '--others', '--exclude-standard'),
    ])
    return [...paths].filter((p) => existsSync(p)).sort()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    process.chdir(fileURLToPath(new URL('..', import.meta.url)))
    const base = process.env.BASE || 'origin/dev'
    const paths = changedPaths(base)
    const steps = planChecks(paths)
    console.log(
        `check-fast: ${paths.length} changed file(s) since ${base}, ${steps.length} step(s)`,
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
