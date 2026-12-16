// Keeps the project skills (.claude/skills/<name>/) pointing at the tree (`make verify-skills`,
// part of `make check`). Fails when:
// - a SKILL.md has no frontmatter, its `name` is not the name of its folder (lowercase,
//   hyphens, at most 64 characters), or its `description` is empty, longer than 1024 characters
//   or holds an angle bracket;
// - a repository path in backticks in a skill's markdown does not exist;
// - a relative markdown link of a skill names a file that does not exist.
//
// A backticked span is a path when it has no space and no placeholder (`<`, `*`, `…`, `{`, `$`)
// and either names a file (`route-contracts.spec.ts`: some file of the tree has that name) or
// starts with a folder of the tree or a backend import alias (`#app/…`, `#database/…`).
// It is looked up from the repository root and from the package roots below, so
// `app/features/auth/jobs.ts` and `shared/src/access/index.ts` resolve; an import specifier
// ending in `.js` also matches its `.ts` source. Relative specifiers (`./x.js`) are not checked.
//
// Usage: node scripts/verify-skills.mjs
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

export const SKILLS_DIR = '.claude/skills'
/** Where a path written without its package prefix is looked up, in order. */
const BASES = [
    '',
    'packages',
    'packages/backend',
    'packages/backend/src',
    'packages/backend/src/app',
    'packages/frontend/src',
]
/** Backend import aliases (packages/backend/package.json `imports`) and their folders. */
const ALIASES = {
    '#app/': 'packages/backend/src/app/',
    '#config/': 'packages/backend/src/config/',
    '#vendor/': 'packages/backend/src/vendor/',
    '#database/': 'packages/backend/src/database/',
    '#drizzle/': 'packages/backend/src/drizzle/',
}
/** Folders that are not sources: never a target, never searched for a file name. */
const SKIPPED = new Set(['node_modules', 'dist', '.git', 'coverage'])
const SKIPPED_PATHS = new Set([
    '.claude/worktrees',
    'documentation/.vitepress/dist',
    'documentation/.vitepress/cache',
])
const FILE_NAME = /^[\w.-]+\.(ts|mjs|js|json|md|vue|sql|sh|yml|yaml|css|example)$/
const PLACEHOLDER = /[<>*…{}$\s]|\.\.\.|^\.|^\/|^@|:/
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** Every file under `root` (repository-relative, posix), skipping build output. */
function listFiles(root, dir = '') {
    const absolute = join(root, dir)
    if (!existsSync(absolute)) return []
    return readdirSync(absolute, { withFileTypes: true })
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .flatMap((entry) => {
            const path = dir === '' ? entry.name : `${dir}/${entry.name}`
            if (SKIPPED.has(entry.name) || SKIPPED_PATHS.has(path)) return []
            return entry.isDirectory() ? listFiles(root, path) : [path]
        })
}

/** The backticked spans of `text` outside fenced code blocks, with their line numbers. */
export function codeSpansOf(text) {
    const spans = []
    let fenced = false
    text.split('\n').forEach((line, index) => {
        if (/^\s*```/.test(line)) {
            fenced = !fenced
            return
        }
        if (fenced) return
        for (const match of line.matchAll(/`([^`]+)`/g)) {
            spans.push({ text: match[1], line: index + 1 })
        }
    })
    return spans
}

/** The relative link targets of `text` (no scheme, no anchor-only link), with line numbers. */
export function relativeLinksOf(text) {
    const links = []
    text.split('\n').forEach((line, index) => {
        for (const match of line.matchAll(/\]\(([^)\s]+)\)/g)) {
            const target = match[1].replace(/#.*$/, '')
            if (target === '' || /^[a-z]+:/i.test(target)) continue
            links.push({ target, line: index + 1 })
        }
    })
    return links
}

/**
 * Whether `span` names something of the tree: a path (aliased, from the root or a package root)
 * or a file name. `null` when the span is not a path at all.
 */
export function resolveSpan(span, { exists, fileNames, topLevel }) {
    const text = span.replace(/\/+$/, '')
    if (text === '' || PLACEHOLDER.test(text) || text.startsWith('#logger')) return null
    const alias = Object.keys(ALIASES).find((prefix) => text.startsWith(prefix))
    const candidates = []
    if (alias !== undefined) {
        candidates.push(ALIASES[alias] + text.slice(alias.length))
    } else if (text.includes('/')) {
        if (!topLevel.has(text.split('/')[0])) return null
        for (const base of BASES) candidates.push(base === '' ? text : `${base}/${text}`)
    } else {
        if (!FILE_NAME.test(text)) return null
        return fileNames.has(text) || fileNames.has(text.replace(/\.js$/, '.ts'))
    }
    return candidates.some(
        (path) => exists(path) || (path.endsWith('.js') && exists(path.replace(/\.js$/, '.ts'))),
    )
}

/** Why the frontmatter of `skillFile` (text of .claude/skills/<folder>/SKILL.md) is wrong. */
export function frontmatterProblems(text, folder) {
    const at = `${SKILLS_DIR}/${folder}/SKILL.md`
    const block = /^---\n([\s\S]*?)\n---\n/.exec(text)
    if (block === null) return [`${at}: no frontmatter`]
    const fields = block[1]
    const name = /^name:\s*(.+)$/m.exec(fields)?.[1]?.trim()
    const problems = []
    if (name !== folder) problems.push(`${at}: name must be "${folder}", the name of its folder`)
    if (!NAME.test(folder) || folder.length > 64) {
        problems.push(
            `${at}: the folder name must be lowercase with hyphens, at most 64 characters`,
        )
    }
    // `description: >` (folded) or a plain one-line value.
    const description = /^description:[ \t]*(?:[>|][-+]?[ \t]*\n((?:[ \t]+.*\n?)+)|(.+))$/m.exec(
        fields,
    )
    const value = (description?.[1] ?? description?.[2] ?? '').replace(/\s+/g, ' ').trim()
    if (value === '') problems.push(`${at}: description is empty`)
    if (value.length > 1024) {
        problems.push(`${at}: description has ${value.length} characters, at most 1024`)
    }
    if (/[<>]/.test(value)) problems.push(`${at}: description must not hold < or >`)
    return problems
}

/** Every problem of the skills under `root`; empty when they are sound. */
export function verifySkills(root = REPO_ROOT) {
    const skillsRoot = join(root, SKILLS_DIR)
    if (!existsSync(skillsRoot)) return []
    const files = listFiles(root)
    const fileSet = new Set(files)
    const folders = new Set(
        files.flatMap((file) =>
            posix
                .dirname(file)
                .split('/')
                .map((_, i, parts) => parts.slice(0, i + 1).join('/')),
        ),
    )
    const context = {
        exists: (path) => fileSet.has(path) || folders.has(path),
        fileNames: new Set(files.map((file) => posix.basename(file))),
        topLevel: new Set([
            ...readdirSync(root),
            ...BASES.filter((base) => base !== '').flatMap((base) =>
                existsSync(join(root, base)) ? readdirSync(join(root, base)) : [],
            ),
        ]),
    }
    const problems = []
    const skillFolders = readdirSync(skillsRoot, { withFileTypes: true }).sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )
    for (const folder of skillFolders) {
        if (!folder.isDirectory()) continue
        const skillFile = `${SKILLS_DIR}/${folder.name}/SKILL.md`
        if (!fileSet.has(skillFile)) {
            problems.push(`${SKILLS_DIR}/${folder.name}: no SKILL.md`)
            continue
        }
        problems.push(
            ...frontmatterProblems(readFileSync(join(root, skillFile), 'utf8'), folder.name),
        )
        const markdown = files.filter(
            (file) => file.startsWith(`${SKILLS_DIR}/${folder.name}/`) && file.endsWith('.md'),
        )
        for (const file of markdown) {
            const text = readFileSync(join(root, file), 'utf8')
            for (const span of codeSpansOf(text)) {
                if (resolveSpan(span.text, context) === false) {
                    problems.push(`${file}:${span.line}: \`${span.text}\` does not exist`)
                }
            }
            for (const link of relativeLinksOf(text)) {
                const target = posix.normalize(posix.join(posix.dirname(file), link.target))
                if (!context.exists(target.replace(/\/+$/, ''))) {
                    problems.push(`${file}:${link.line}: link ${link.target} does not exist`)
                }
            }
        }
    }
    return problems
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const problems = verifySkills()
    if (problems.length > 0) {
        console.error(`verify-skills: ${problems.length} problem(s)\n${problems.join('\n')}`)
        console.error('Fix the skill, or the path it names (documentation/en/reference/make.md).')
        process.exit(1)
    }
    console.log('verify-skills: ok')
}
