// Keeps the project skills (.claude/skills/<name>/) pointing at the tree (`make verify-skills`,
// part of `make check`). Fails when:
// - a SKILL.md has no frontmatter, its `name` is not the name of its folder (lowercase,
//   hyphens, at most 64 characters), or its `description` is empty, longer than 1024 characters
//   or holds an angle bracket;
// - a repository path in backticks in a skill's markdown does not exist;
// - a relative markdown link of a skill names a file that does not exist;
// - a `make <target>` a skill gives as a command is not a target of the root Makefile;
// - a `pnpm <script>` (`pnpm --filter <package> <script>`, `pnpm -C <dir> <script>`) is not a
//   script of the root package.json or of that package;
// - the group ids a skill lists after `sidebarGroups` are not the ids of `sidebarGroups` in
//   documentation/.vitepress/config.ts.
//
// Commands are read from backticked spans and shell fences, never from prose.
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

/** An opening or closing fence: three or more backticks or tildes, then the info string. */
const FENCE = /^\s*(`{3,}|~{3,})(.*)$/

/**
 * The fenced code blocks of markdown `text` and its lines outside them, with 1-based line numbers.
 * A block is closed only by a fence of the same character, no shorter than the one that opened it,
 * with nothing after it, so a ```` fence may hold ``` lines; an unclosed block runs to the end.
 * `lang` is the first word of the info string, lower case (`ts` of ```` ```ts:line-numbers ````),
 * `info` the whole info string; the fence lines themselves belong to neither list.
 */
export function scanFences(text) {
    const blocks = []
    const outside = []
    let block = null
    text.split('\n').forEach((line, index) => {
        const lineNumber = index + 1
        const fence = FENCE.exec(line)
        if (block === null) {
            // A backtick fence's info string holds no backtick (CommonMark).
            if (fence !== null && !(fence[1][0] === '`' && fence[2].includes('`'))) {
                const info = fence[2].trim()
                block = {
                    marker: fence[1],
                    lang: (/^[\w+#-]+/.exec(info)?.[0] ?? '').toLowerCase(),
                    info,
                    start: lineNumber,
                    lines: [],
                }
                blocks.push(block)
            } else {
                outside.push({ text: line, line: lineNumber })
            }
            return
        }
        if (
            fence !== null &&
            fence[1][0] === block.marker[0] &&
            fence[1].length >= block.marker.length &&
            fence[2].trim() === ''
        ) {
            block = null
            return
        }
        block.lines.push({ text: line, line: lineNumber })
    })
    return {
        blocks: blocks.map(({ marker: _marker, ...rest }) => rest),
        outside,
    }
}

/** The fenced code blocks of markdown `text`: `{ lang, info, start, lines: [{ text, line }] }`. */
export function fencedBlocksOf(text) {
    return scanFences(text).blocks
}

/** The backticked spans of `text` outside fenced code blocks, with their line numbers. */
export function codeSpansOf(text) {
    const spans = []
    for (const { text: line, line: lineNumber } of scanFences(text).outside) {
        for (const match of line.matchAll(/`([^`]+)`/g)) {
            spans.push({ text: match[1], line: lineNumber })
        }
    }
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

/** Fenced blocks whose lines are shell commands. */
/** Languages of a shell block; a block without a language counts as shell too. */
const SHELL_LANGS = new Set(['', 'bash', 'sh', 'shell', 'zsh', 'console'])
/** Whether a block of fencedBlocksOf is a shell block (its info string is a shell language only). */
export function isShellBlock(block) {
    return SHELL_LANGS.has(block.lang) && block.info === block.lang
}
/** pnpm's own commands: what follows them is not a script of a package. */
const PNPM_BUILTINS = new Set([
    'add',
    'audit',
    'config',
    'create',
    'dlx',
    'env',
    'exec',
    'i',
    'import',
    'init',
    'install',
    'link',
    'list',
    'ls',
    'outdated',
    'pack',
    'prune',
    'publish',
    'rebuild',
    'remove',
    'rm',
    'store',
    'un',
    'uninstall',
    'unlink',
    'up',
    'update',
    'why',
])
/** pnpm options that take a value as the next word. */
const PNPM_VALUE_OPTIONS = new Set(['--filter', '-F', '-C', '--dir', '--workspace-concurrency'])
const WORD = /^[a-z0-9][\w:.-]*$/
/** A fence comment that is a command: `# make gen-resource …`, `# pnpm --filter …`, not `# make sure`. */
const COMMAND_COMMENT = /^(make|pnpm)\s+(-|[a-z0-9]+[-:])/

/**
 * The shell text of `text` a skill gives as commands, with line numbers: the backticked spans
 * outside fences and the lines of shell fences (a `#` comment only when it is a command whose
 * first word is an option or holds `-` or `:`: `# make gen-resource ARGS=…`). Prose is not read, so
 * "make something configurable" is not a command.
 */
export function commandTextsOf(text) {
    const { blocks, outside } = scanFences(text)
    const texts = []
    for (const { text: line, line: lineNumber } of outside) {
        for (const match of line.matchAll(/`([^`]+)`/g)) {
            texts.push({ text: match[1], line: lineNumber })
        }
    }
    for (const block of blocks.filter(isShellBlock)) {
        for (const { text: line, line: lineNumber } of block.lines) {
            const [code, comment] = line.split(/(?:^|\s)#\s*/, 2)
            texts.push({ text: code, line: lineNumber })
            if (COMMAND_COMMENT.test(comment ?? '')) texts.push({ text: comment, line: lineNumber })
        }
    }
    return texts.sort((a, b) => a.line - b.line)
}

/**
 * The `make` targets and `pnpm` scripts that `command` runs. A target or script with a
 * placeholder (`make <target>`) is not returned. `pnpm -r` and a filter that is not one package
 * name (`'!backend'`, `./packages/*`) run in several packages: their script is not returned.
 */
export function commandsOf(command) {
    const found = []
    // A quoted argument is one word: `make services-up ARGS="redis s3"` runs one target.
    const quoted = command.replace(/(["'])[^"']*\1/g, (text) => text.replace(/\s+/g, '_'))
    for (const part of quoted.split(/&&|\|\||[;|]/)) {
        const words = part.trim().split(/\s+/)
        const start = words.findIndex((word) => word === 'make' || word === 'pnpm')
        if (start === -1) continue
        const rest = words.slice(start + 1)
        if (words[start] === 'make') {
            for (const raw of rest) {
                if (raw.startsWith('-') || raw.includes('=')) continue
                // Sentence punctuation after a target (`make init: install, …`) ends the command.
                const word = raw.replace(/[:.,;)!?]+$/, '')
                if (!WORD.test(word)) break
                found.push({ tool: 'make', name: word })
                if (word !== raw) break
            }
            continue
        }
        let pkg = { kind: 'root' }
        let i = 0
        for (; i < rest.length && rest[i].startsWith('-'); i++) {
            const [option, inline] = rest[i].split('=')
            const value = inline ?? (PNPM_VALUE_OPTIONS.has(option) ? rest[++i] : undefined)
            if (option === '-r' || option === '--recursive') pkg = { kind: 'many' }
            else if (option === '--filter' || option === '-F') {
                pkg =
                    /^[\w@/.-]+$/.test(value ?? '') &&
                    !value.includes('*') &&
                    !value.startsWith('.')
                        ? { kind: 'name', value }
                        : { kind: 'many' }
            } else if (option === '-C' || option === '--dir') pkg = { kind: 'dir', value }
        }
        let script = rest[i]
        if (script === 'run') script = rest[i + 1]
        if (script === undefined || PNPM_BUILTINS.has(script) || !WORD.test(script)) continue
        if (pkg.kind === 'many') continue
        found.push({ tool: 'pnpm', name: script, pkg })
    }
    return found
}

/** The targets a Makefile defines: the names left of `:` on its rule lines. */
export function makeTargetsOf(text) {
    const targets = new Set()
    for (const line of text.split('\n')) {
        const rule = /^([\w.%/-]+(?:[ \t]+[\w.%/-]+)*)[ \t]*:(?![:=])/.exec(line)
        if (rule === null) continue
        for (const target of rule[1].split(/\s+/)) {
            if (!target.startsWith('.')) targets.add(target)
        }
    }
    return targets
}

/** The `id`s of `sidebarGroups` in the text of documentation/.vitepress/config.ts. */
export function sidebarGroupIdsOf(configText) {
    const start = configText.indexOf('const sidebarGroups')
    if (start === -1) return null
    const end = configText.indexOf('\n]', start)
    const body = configText.slice(start, end === -1 ? undefined : end)
    return [...body.matchAll(/\bid:\s*'([\w-]+)'/g)].map((match) => match[1])
}

/**
 * The group ids a skill lists after `sidebarGroups` (`` `sidebarGroups` (`a`, `b`) ``), with
 * the line of the list.
 */
export function listedSidebarGroupsOf(text) {
    const lists = []
    for (const match of text.matchAll(/`sidebarGroups`\s*\(([^)]*)\)/g)) {
        lists.push({
            ids: [...match[1].matchAll(/`([^`]+)`/g)].map((id) => id[1]),
            line: text.slice(0, match.index).split('\n').length,
        })
    }
    return lists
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

/** A package.json under `root` (`dir` repository-relative), or null when there is none. */
function readPackage(root, dir) {
    const file = join(root, dir, 'package.json')
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}

/** Workspace packages outside packages/ (pnpm-workspace.yaml). */
const WORKSPACE_DIRS = ['documentation']

/** The packages a command can name: the root, `-C <dir>` and `--filter <name>`. */
export function packagesOf(root) {
    const root_ = readPackage(root, '')
    const byName = new Map()
    const packagesDir = join(root, 'packages')
    if (existsSync(packagesDir)) {
        for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
            const dir = `packages/${entry.name}`
            const json = entry.isDirectory() ? readPackage(root, dir) : null
            if (json?.name !== undefined) byName.set(json.name, { dir, json })
        }
    }
    for (const dir of WORKSPACE_DIRS) {
        const json = readPackage(root, dir)
        if (json?.name !== undefined) byName.set(json.name, { dir, json })
    }
    if (root_?.name !== undefined) byName.set(root_.name, { dir: '', json: root_ })
    return {
        resolve(pkg) {
            if (pkg.kind === 'root') return { dir: '', json: root_ }
            if (pkg.kind === 'name') return byName.get(pkg.value) ?? { dir: null, json: null }
            const dir = posix.normalize(pkg.value ?? '').replace(/\/+$/, '')
            return { dir, json: readPackage(root, dir) }
        },
    }
}

/** Why `command` (a make target or a pnpm script a skill runs) does not exist; null when it does. */
export function commandProblem(command, { makeTargets, packages }) {
    if (command.tool === 'make') {
        return makeTargets.has(command.name)
            ? null
            : `make ${command.name}: no target ${command.name} in the Makefile`
    }
    const where =
        command.pkg.kind === 'name'
            ? `--filter ${command.pkg.value} `
            : command.pkg.kind === 'dir'
              ? `-C ${command.pkg.value} `
              : ''
    const { dir, json } = packages.resolve(command.pkg)
    if (json === null) return `pnpm ${where}${command.name}: no such package`
    const file = dir === '' ? 'package.json' : `${dir}/package.json`
    return json.scripts?.[command.name] === undefined
        ? `pnpm ${where}${command.name}: no script ${command.name} in ${file}`
        : null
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
    const makefile = join(root, 'Makefile')
    const commandContext = {
        makeTargets: existsSync(makefile)
            ? makeTargetsOf(readFileSync(makefile, 'utf8'))
            : new Set(),
        packages: packagesOf(root),
    }
    const configFile = join(root, 'documentation/.vitepress/config.ts')
    const sidebarIds = existsSync(configFile)
        ? sidebarGroupIdsOf(readFileSync(configFile, 'utf8'))
        : null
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
            for (const piece of commandTextsOf(text)) {
                for (const command of commandsOf(piece.text)) {
                    const problem = commandProblem(command, commandContext)
                    if (problem !== null) problems.push(`${file}:${piece.line}: ${problem}`)
                }
            }
            for (const list of listedSidebarGroupsOf(text)) {
                const expected = sidebarIds ?? []
                if (list.ids.join(',') !== expected.join(',')) {
                    problems.push(
                        `${file}:${list.line}: sidebarGroups lists ${list.ids.join(', ')}; ` +
                            `documentation/.vitepress/config.ts has ${expected.join(', ') || 'none'}`,
                    )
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
        console.error(
            'Fix the skill, or the path, target or script it names (documentation/en/reference/make.md).',
        )
        process.exit(1)
    }
    console.log('verify-skills: ok')
}
