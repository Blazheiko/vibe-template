// What `make new-project` and `pnpm template:add` share, and what stays in a generated project (so
// template:add can use it there): the record of the template (.template.json), the PostgreSQL
// image the modules need, the env file edits, and the rule that renames the template to the
// project.
//
// Documentation: documentation/en/guide/new-project.md, documentation/en/guide/template-add.md.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const TEMPLATE_FILE = '.template.json'
export const ENV_EXAMPLE = 'packages/backend/.env.example'
export const ENV_FILE = 'packages/backend/.env'
export const MIGRATIONS = 'packages/backend/src/drizzle/migrations'
export const POSTGRES_IMAGES = {
    plain: 'postgres:16',
    pgvector: 'pgvector/pgvector:1.0.0-pg16-trixie',
}
/** Where the database of a project lives (`postgres` of .template.json). */
export const POSTGRES_MODES = ['compose', 'external']

/** The PostgreSQL image the modules need: pgvector when one of them asks for it. */
export const postgresImageFor = (manifests) =>
    manifests.some((manifest) => manifest.infrastructure.postgres === 'pgvector')
        ? POSTGRES_IMAGES.pgvector
        : POSTGRES_IMAGES.plain

/** `text` (an env file) with `NAME=value` set: the line replaced, or added at the end. */
export function setEnv(text, name, value) {
    const line = new RegExp(`^${name}=.*$`, 'm')
    if (line.test(text)) return text.replace(line, `${name}=${value}`)
    return `${text.replace(/\n*$/, '\n')}${name}=${value}\n`
}

/** Whether `name` is set in the env file text (`NAME=` or a commented `# NAME=`). */
export const envHas = (text, name) => new RegExp(`^(# ?)?${name}=`, 'm').test(text)

const isEnvVariable = (line) => /^(# ?)?[A-Z][A-Z0-9_]*=/.test(line)
const envNameOf = (line) => /^(?:# ?)?([A-Z][A-Z0-9_]*)=/.exec(line)?.[1]

/**
 * `text` (an env example file) without the variables `names`: their lines go, and so does the
 * comment above them when no variable of its group is left. Blank lines are not doubled.
 */
export function removeEnvVariables(text, names) {
    const lines = text.split('\n')
    const out = []
    let i = 0
    while (i < lines.length) {
        if (lines[i].trim() === '') {
            out.push(lines[i++])
            continue
        }
        // A group: comment lines, then the variables right under them.
        const comments = []
        while (i < lines.length && lines[i].startsWith('#') && !isEnvVariable(lines[i])) {
            comments.push(lines[i++])
        }
        const variables = []
        while (i < lines.length && isEnvVariable(lines[i])) variables.push(lines[i++])
        const kept = variables.filter((line) => !names.includes(envNameOf(line)))
        if (variables.length > 0 && kept.length === 0) continue
        out.push(...comments, ...kept)
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

/**
 * The groups of `source` (an env example file of the template) that hold one of `names`, as text:
 * each group's comment (when every variable of it is among `names`) and its lines of `names`.
 */
export function envGroupsOf(source, names) {
    const lines = source.split('\n')
    const groups = []
    let i = 0
    while (i < lines.length) {
        if (lines[i].trim() === '') {
            i++
            continue
        }
        const comments = []
        while (i < lines.length && lines[i].startsWith('#') && !isEnvVariable(lines[i])) {
            comments.push(lines[i++])
        }
        const variables = []
        while (i < lines.length && isEnvVariable(lines[i])) variables.push(lines[i++])
        const own = variables.filter((line) => names.includes(envNameOf(line)))
        if (own.length === 0) continue
        groups.push([...(own.length === variables.length ? comments : []), ...own].join('\n'))
    }
    return groups
}

/**
 * `project` (an env example file) with the variables `names` put back from the template's
 * `source`. `others` are the variables of the modules still not in the project. When the file is
 * what new-project left (`source` without `names` and `others`), the result is `source` without
 * `others` only: the lines come back where they were. Otherwise the groups of `names` are added
 * at the end. Variables already in `project` are left as they are.
 */
export function addEnvVariables(project, source, names, others) {
    const missing = names.filter((name) => !envHas(project, name))
    if (missing.length === 0) return project
    if (project === removeEnvVariables(source, [...names, ...others])) {
        return removeEnvVariables(source, others)
    }
    const groups = envGroupsOf(source, missing)
    return `${project.replace(/\n*$/, '\n')}\n${groups.join('\n\n')}\n`
}

// ---------------------------------------------------------------------------------------------
// The rename rule

/**
 * Where the template is named and the project keeps the name on purpose: the copyright notice of
 * the license (MIT asks to keep it), the pages about the template's author (attribution), the
 * internal history of the template (docs/: plans, decisions), the record of the template
 * (.template.json) and this file, whose rule template:add applies in the project to the module
 * files it brings. Paths from the project root; a folder ends with `/`.
 */
export const RENAME_EXCEPTIONS = [
    'LICENSE',
    'docs/',
    'documentation/reference/author.md',
    'documentation/en/reference/author.md',
    TEMPLATE_FILE,
    'scripts/template-project.mjs',
]

/** Never walked: dependencies, Git and caches. */
const SKIPPED_FOLDERS = new Set(['node_modules', '.git', '.pnpm-store', 'cache'])

/** "acme-shop" -> "Acme Shop". */
export const titleOf = (name) =>
    name
        .split('-')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')

/**
 * The mentions of the template and what each becomes, in order (an address before the name it
 * holds). `repo` is `<owner>/<name>` of the project's repository.
 */
export function renameRules({ name, repo }) {
    const [owner, repoName] = repo.split('/')
    const title = titleOf(name)
    return [
        ['https://github.com/Blazheiko/vibe-template', `https://github.com/${repo}`],
        ['Blazheiko/vibe-template', repo],
        [
            'https://blazheiko.github.io/vibe-template',
            `https://${owner.toLowerCase()}.github.io/${repoName}`,
        ],
        // The base path of the documentation site (GitHub Pages serves it under the repository).
        ['/vibe-template/', `/${repoName}/`],
        ['vibe-template', name],
        ['vibe_template', name.replaceAll('-', '_')],
        ['Vibe Template', title],
        // The short product name (shared/src/product): up to 12 characters.
        ["shortName: 'Vibe',", `shortName: '${title.slice(0, 12).trim()}',`],
        // The process title (APP_NAME) of the optional settings.
        ['APP_NAME=uwebsockets-api', `APP_NAME=${name}`],
    ]
}

export const isException = (path, exceptions) =>
    exceptions.some((entry) => (entry.endsWith('/') ? path.startsWith(entry) : path === entry))

/** Every file under `root` (paths from it), without dependencies, Git and caches. */
export function walkFiles(root, { skipBuilt }) {
    const found = []
    const walk = (rel) => {
        for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
            const path = rel === '' ? entry.name : `${rel}/${entry.name}`
            if (entry.isDirectory()) {
                if (SKIPPED_FOLDERS.has(entry.name)) continue
                if (skipBuilt && /^(dist|dist-[a-z-]+|coverage[a-z-]*)$/.test(entry.name)) continue
                walk(path)
            } else if (entry.isFile()) found.push(path)
        }
    }
    walk('')
    return found.sort()
}

/** The text of a file, or null for a binary one (a NUL byte in it). */
export function textOf(file) {
    const bytes = readFileSync(file)
    return bytes.includes(0) ? null : bytes.toString('utf8')
}

/** Renames the template to the project in every text file of `root` but the exceptions. */
export function applyRename(root, rules) {
    const changed = []
    for (const path of walkFiles(root, { skipBuilt: true })) {
        if (isException(path, RENAME_EXCEPTIONS)) continue
        const text = textOf(join(root, path))
        if (text === null) continue
        let next = text
        for (const [from, to] of rules) next = next.replaceAll(from, to)
        if (next !== text) {
            writeFileSync(join(root, path), next)
            changed.push(path)
        }
    }
    return changed
}
