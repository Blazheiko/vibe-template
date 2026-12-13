import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'

// Structural drift checks between the repository and its documentation:
// - Makefile targets vs reference/make.md
// - package.json scripts vs reference/scripts.md
// - packages/shared/package.json exports vs shared/index.md
// - packages/backend/src/ top-level, app/* and vendor/* directories vs backend/index.md tree
// - #app/*, #config/*, #vendor/*, #database/*, #drizzle/* imports inside fenced code blocks

const ALIAS_TARGETS = {
    '#app/': 'packages/backend/src/app/',
    '#config/': 'packages/backend/src/config/',
    '#vendor/': 'packages/backend/src/vendor/',
    '#database/': 'packages/backend/src/database/',
    '#drizzle/': 'packages/backend/src/drizzle/',
}

const PLACEHOLDER_IMPORT = /[<>*…]|\b(example|notes|hello|my-|foo|bar|billing|api-key-guard)\b/i

const isSkippedDocDir = (posix) =>
    posix.split('/').includes('node_modules') || /(^|\/)\.vitepress\/(dist|cache)$/.test(posix)

const walkMarkdown = (root, dir) => {
    const abs = join(root, dir)
    if (!existsSync(abs)) return []
    return readdirSync(abs, { withFileTypes: true }).flatMap((entry) => {
        const rel = join(dir, entry.name)
        const posix = rel.split(sep).join('/')
        if (entry.isDirectory()) {
            return isSkippedDocDir(posix) ? [] : walkMarkdown(root, rel)
        }
        return entry.name.endsWith('.md') ? [posix] : []
    })
}

const listSubdirs = (absDir) => {
    if (!existsSync(absDir)) return []
    return readdirSync(absDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('__'))
        .map((entry) => entry.name)
        .sort()
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Every Makefile target with a `##` description missing from `docPath`. */
export function makefileDocDrift(root, docPath) {
    const makefile = readFileSync(join(root, 'Makefile'), 'utf8')
    const doc = readFileSync(join(root, docPath), 'utf8')
    const targets = makefile
        .split('\n')
        .filter((line) => /^[a-zA-Z0-9_-]+:.*##/.test(line))
        .map((line) => line.split(':')[0])
        .filter((target) => target !== undefined)

    const missing = []
    for (const target of targets) {
        const mentioned = doc.includes(`\`${target}\``) || doc.includes(`\`make ${target}\``)
        if (!mentioned) missing.push(`${docPath}: missing Makefile target "${target}"`)
    }
    return missing
}

/**
 * Compares `package.json#scripts` against the `## <heading>` tables in `docPath`.
 * `sections` is an array of `[heading, packageJsonRelPath]`.
 */
export function scriptsDocDrift(root, docPath, sections) {
    const doc = readFileSync(join(root, docPath), 'utf8')
    const problems = []

    for (const [heading, pkgPath] of sections) {
        const pkg = JSON.parse(readFileSync(join(root, pkgPath), 'utf8'))
        const actual = Object.keys(pkg.scripts ?? {})
        const actualSet = new Set(actual)

        const sectionRe = new RegExp(
            `(?:^|\\n)## ${escapeRegExp(heading)}\\n([\\s\\S]*?)(?=\\n## |$)`,
        )
        const match = sectionRe.exec(doc)
        if (match === null) {
            problems.push(`${docPath}: missing section "## ${heading}"`)
            continue
        }

        const documented = new Set()
        for (const row of match[1].matchAll(/^\|\s*`([^`]+)`\s*\|\s*`[^`]+`\s*\|/gm)) {
            if (row[1] !== undefined) documented.add(row[1])
        }

        for (const name of actual) {
            if (!documented.has(name)) {
                problems.push(`${docPath} [${heading}]: missing script "${name}" from ${pkgPath}`)
            }
        }
        for (const name of documented) {
            if (!actualSet.has(name)) {
                problems.push(`${docPath} [${heading}]: stale script "${name}" not in ${pkgPath}`)
            }
        }
    }
    return problems
}

/** Checks that every non-wildcard subpath in `packages/shared/package.json#exports` is documented. */
export function sharedExportsDocDrift(root, docPath) {
    const pkg = JSON.parse(readFileSync(join(root, 'packages/shared/package.json'), 'utf8'))
    const doc = readFileSync(join(root, docPath), 'utf8')
    const problems = []

    for (const key of Object.keys(pkg.exports ?? {})) {
        if (key === '.' || key.includes('*')) continue
        if (!doc.includes(`\`${key}\``)) {
            problems.push(`${docPath}: missing shared export "${key}"`)
        }
    }
    return problems
}

/**
 * Parses top-level directories and second-level `app/*` and `vendor/*` directories from the
 * fenced `packages/backend/src/` tree in `docPath`.
 */
export function parseBackendTreeDirs(docText) {
    const match = /```text\npackages\/backend\/src\/\n([\s\S]*?)```/.exec(docText)
    if (match === null) return null

    const top = new Set()
    const nested = { app: new Set(), vendor: new Set() }
    let currentTop = null

    for (const line of match[1].split('\n')) {
        const topMatch = /^[├└]── ([a-z0-9-]+)\//.exec(line)
        if (topMatch?.[1] !== undefined) {
            currentTop = topMatch[1]
            top.add(currentTop)
            continue
        }
        if (/^[├└]── /.test(line)) {
            currentTop = null
            continue
        }
        const subMatch = /^│ {3}[├└]── ([a-z0-9-]+)\//.exec(line)
        if (subMatch?.[1] !== undefined && (currentTop === 'app' || currentTop === 'vendor')) {
            nested[currentTop].add(subMatch[1])
        }
    }
    return { top, app: nested.app, vendor: nested.vendor }
}

/**
 * Checks that the `packages/backend/src/` tree in `docPath` matches the actual directories at
 * `src/*`, `src/app/*` and `src/vendor/*` (no missing and no stale directories).
 */
export function backendTreeDocDrift(root, docPath) {
    const doc = readFileSync(join(root, docPath), 'utf8')
    const parsed = parseBackendTreeDirs(doc)
    if (parsed === null) {
        return [`${docPath}: missing \`\`\`text packages/backend/src/ directory tree block`]
    }

    const problems = []
    const checks = [
        ['packages/backend/src', parsed.top, 'src'],
        ['packages/backend/src/app', parsed.app, 'src/app'],
        ['packages/backend/src/vendor', parsed.vendor, 'src/vendor'],
    ]

    for (const [relDir, docSet, label] of checks) {
        const actual = listSubdirs(join(root, relDir))
        const actualSet = new Set(actual)
        for (const dir of actual) {
            if (!docSet.has(dir)) {
                problems.push(`${docPath}: missing directory "${label}/${dir}/" in tree`)
            }
        }
        for (const dir of [...docSet].sort()) {
            if (!actualSet.has(dir)) {
                problems.push(`${docPath}: stale directory "${label}/${dir}/" in tree`)
            }
        }
    }
    return problems
}

const aliasExists = (root, specifier) => {
    for (const [prefix, target] of Object.entries(ALIAS_TARGETS)) {
        if (!specifier.startsWith(prefix)) continue
        const rest = specifier.slice(prefix.length)
        const base = join(root, target, rest)
        const candidates = [base, `${base}.ts`, join(base, 'index.ts')]
        if (rest.endsWith('.js')) {
            candidates.push(join(root, target, rest.replace(/\.js$/, '.ts')))
            candidates.push(join(root, target, rest.replace(/\.js$/, '.d.ts')))
        }
        return candidates.some((candidate) => existsSync(candidate))
    }
    return true
}

/**
 * Checks `#app/*`, `#config/*`, `#vendor/*`, `#database/*` and `#drizzle/*` imports inside fenced
 * code blocks across `documentation/**\/*.md`.
 */
export function brokenDocAliasImports(root) {
    const problems = []
    for (const file of walkMarkdown(root, 'documentation').sort()) {
        const lines = readFileSync(join(root, file), 'utf8').split('\n')
        let inFence = false
        lines.forEach((line, index) => {
            if (line.trim().startsWith('```')) {
                inFence = !inFence
                return
            }
            if (!inFence) return
            for (const match of line.matchAll(/from\s+['"](#[^'"]+)['"]/g)) {
                const specifier = match[1]
                if (specifier === undefined || specifier === '#logger') continue
                if (PLACEHOLDER_IMPORT.test(specifier)) continue
                if (!aliasExists(root, specifier)) {
                    problems.push(`${file}:${index + 1} broken alias import "${specifier}"`)
                }
            }
        })
    }
    return problems
}
