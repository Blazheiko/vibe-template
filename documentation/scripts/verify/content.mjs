import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

import {
    codeSpansOf,
    commandProblem,
    commandsOf,
    commandTextsOf,
    fencedBlocksOf,
    isShellBlock,
    makeTargetsOf,
    packagesOf,
} from '../../../scripts/verify-skills.mjs'
import { codeLinksOf, isGeneratedProject } from './code-links.mjs'
import { snippetMismatch, snippetsOf } from './snippets.mjs'

// What the pages of documentation/ name must exist in the repository (`pnpm docs:verify`). For
// every page of both locales the check reports `file:line — what is wrong` when:
// - a `make <target>` (a backticked span or a line of a shell fence) is not a target of the root
//   Makefile;
// - a `pnpm <script>` (`pnpm run <script>`, `pnpm --filter <package> <script>`,
//   `pnpm -C <dir> <script>`) is not a script of that package.json; pnpm's own commands
//   (`install`, `exec`, `dlx`, …) are not scripts. A bare `pnpm <script>` that the root does not
//   have may be a script of a workspace package: the pages show commands run inside a package
//   (the container's working directory is packages/backend, Playwright's `webServer` runs in
//   packages/frontend), so it fails only when no workspace package has it;
// - a repository path in backticks (it holds a `/` and ends with one of PATH_EXTENSIONS) names no
//   file: it is looked up from the root, from the package roots of PATH_BASES, through the import
//   aliases, and as the tail of a repository path (`features/auth/routes.ts`);
// - a repository path inside a fenced code block names no file: an import specifier
//   (`from '#app/…'`, `import('…')`), a path in a comment on the first line of a block
//   (`// app/features/x/x-service.ts`) or in its VitePress title (```` ```ts [file.ts] ````), a word
//   of a shell block; the same rules as a backticked path;
// - an import of a workspace package subpath (`shared/schemas`, `shared/features/x/contract`) is
//   not one of the package's `exports` (wildcard keys included), or the file its `shared-source`
//   (else `import`) condition points at is missing (a target in `dist/` is not checked); npm
//   packages (`@vue/shared`) are not checked;
// - an `<!--@include: file#region-->` names a file that does not exist or a region whose
//   `#region` / `#endregion` markers the file does not hold (VitePress then includes the whole
//   file without a word);
// - a `<!-- snippet: <path> -->` marker names no file, stands above no code block, or its block
//   holds a line that the file does not have, or not in this order (the rules in snippets.mjs);
// - a GitHub link to the template code (`<repository>/blob|tree/main/<path>`) names no path.
//
// The command parsing is the one of `make verify-skills` (scripts/verify-skills.mjs). A span with
// a placeholder (`<name>`, `…`, `*`, `{id}`, `$VAR`, `NAME`, `XXX`) is not a path, nor is build
// output (a `dist/` folder); files the reader creates in a tutorial are listed in TUTORIAL_PATHS
// with their reason. Nothing inside a `::: warning План` / `::: warning Plan` block is checked:
// it describes what is not implemented yet.
//
// A project made from the template (`.template.json`) keeps the template's pages, which name the
// modules it may have left out and template-only commands: only the includes are checked there.

/** Pages are read under this folder of the repository; these folders are not pages. */
export const DOCS_DIR = 'documentation'
const SKIPPED_DOC_DIRS = new Set(['.vitepress', 'node_modules', 'dist', 'scripts'])

/** Folders that are not sources: never searched for a path. */
const SKIPPED = new Set(['node_modules', 'dist', '.git', 'coverage'])
const SKIPPED_PATHS = new Set([
    '.claude/worktrees',
    'documentation/.vitepress/dist',
    'documentation/.vitepress/cache',
])

/** A backticked span is a path when it holds a `/` and ends with one of these extensions. */
const PATH_EXTENSIONS = /\.(ts|mjs|js|json|yml|yaml|sh|vue|md|sql)$/
/** Where a path written without its package prefix is looked up, in order. */
const PATH_BASES = [
    '',
    'packages',
    'packages/backend',
    'packages/backend/src',
    'packages/backend/src/app',
    'packages/frontend',
    'packages/frontend/src',
    'packages/shared',
    'packages/shared/src',
    'documentation',
]
/** Import aliases of the packages (`imports` of packages/backend, `@/` of the frontend). */
const ALIASES = {
    '#app/': 'packages/backend/src/app/',
    '#config/': 'packages/backend/src/config/',
    '#vendor/': 'packages/backend/src/vendor/',
    '#database/': 'packages/backend/src/database/',
    '#drizzle/': 'packages/backend/src/drizzle/',
    '@/': 'packages/frontend/src/',
}
/**
 * A span that stands for many paths or is not a repository path: a placeholder (`<name>`, `…`,
 * `*`, `{id}`, `$VAR`, `...`), a URL or another scheme (`:`), a relative specifier (`./x.ts`),
 * a site or absolute path (`/guide/x.md`, `~/x`), a package specifier (`@scope/x`).
 */
const PLACEHOLDER = /[<>*…{}$\s[\]|]|\.\.\.|:|^\.\.?\/|^\/|^~|^@(?!\/)/
/** An upper-case word in a path is a placeholder: `features/NAME/routes.ts`, `feat-XXX/`. */
const UPPER_PLACEHOLDER = /(^|[/._-])[A-Z]{3,}([/._-]|$)/
/** Build output (`dist/`, `dist-e2e-mock/`): it exists only after a build. */
const BUILD_OUTPUT = /(^|\/)dist(-[\w-]+)?\//
/** Upper-case file names that are real files, not placeholders. */
const UPPER_FILES =
    /(^|\/)(AGENTS|CLAUDE|README|GLOSSARY|CHANGELOG|LICENSE|SKILL|CONTRIBUTING)\.md$/

/**
 * Files a tutorial page has the reader create (or a generator write) that the repository does
 * not hold. Each entry says why it is not checked.
 */
export const TUTORIAL_PATHS = [
    {
        pattern: /(^|\/)features\/hello\//,
        reason: 'guide/first-endpoint: the reader creates the hello feature',
    },
    {
        pattern: /(^|\/)features\/notes\/|^documentation\/(en\/)?backend\/notes\.md$/,
        reason: 'backend/adding-a-feature: pnpm gen:resource notes writes the feature and its page',
    },
    {
        pattern: /(^|\/)src\/endpoints\/notes\.ts$/,
        reason: 'backend/adding-a-feature: the reader writes the frontend call of the notes feature',
    },
    {
        pattern: /(^|\/)shared\/example\//,
        reason: 'backend/scheduler, "Adding a job": the example job calls a service the reader writes',
    },
    {
        pattern: /(^|\/)app\/http\/api-key-guard\.ts$/,
        reason: 'backend/web-and-api-routes: a sketch, under a Plan warning, the reader writes',
    },
    {
        pattern:
            /(^|\/)views\/(__tests__\/)?ProductsView(\.spec)?\.|(^|\/)e2e\/mock\/products\.spec\./,
        reason: 'frontend/adding-a-screen: pnpm gen:screen products writes the screen and its specs',
    },
]

/**
 * Pages left out of the check, each with its reason. Only a temporary gap: the entry goes as soon
 * as the page is fixed.
 */
export const SKIPPED_PAGES = []

/** VitePress' region markers (findRegion in vitepress/dist/node): `[full, tag, name]`. */
const REGION_MARKERS = [
    /^\/\/ ?#?((?:end)?region) ([\w*-]+)$/,
    /^\/\* ?#((?:end)?region) ([\w*-]+) ?\*\/$/,
    /^#pragma ((?:end)?region) ([\w*-]+)$/,
    /^<!-- #?((?:end)?region) ([\w*-]+) -->$/,
    /^#((?:End )Region) ([\w*-]+)$/,
    /^::#((?:end)region) ([\w*-]+)$/,
    /^# ?((?:end)?region) ([\w*-]+)$/,
]
const INCLUDE = /<!--\s*@include:\s*(.*?)\s*-->/g

/**
 * The files of `root` (repository-relative, posix): tracked plus untracked-but-not-ignored ones from
 * git, so a file that exists only as local output or scratch does not count; outside a git
 * repository, every file on disk minus build output.
 */
function listFiles(root) {
    try {
        const out = execFileSync(
            'git',
            ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
            { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 },
        )
        const top = execFileSync('git', ['-C', root, 'rev-parse', '--show-prefix'], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim()
        // Only a repository whose top is `root` itself; a temp dir inside another repo walks.
        if (top === '') {
            return out.split('\0').filter((path) => path !== '' && existsSync(join(root, path)))
        }
    } catch {
        // Not a git repository: walk the tree.
    }
    return walkFiles(root)
}

/** Every file under `root` (repository-relative, posix), skipping build output. */
function walkFiles(root, dir = '') {
    const absolute = join(root, dir)
    if (!existsSync(absolute)) return []
    return readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
        const path = dir === '' ? entry.name : `${dir}/${entry.name}`
        if (SKIPPED.has(entry.name) || SKIPPED_PATHS.has(path)) return []
        return entry.isDirectory() ? walkFiles(root, path) : [path]
    })
}

/** The pages under documentation/ of `root` (repository-relative, posix), sorted. */
export function docPages(root) {
    const walk = (dir) => {
        const absolute = join(root, dir)
        if (!existsSync(absolute)) return []
        return readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
            const path = `${dir}/${entry.name}`
            if (entry.isDirectory()) return SKIPPED_DOC_DIRS.has(entry.name) ? [] : walk(path)
            return entry.name.endsWith('.md') ? [path] : []
        })
    }
    return walk(DOCS_DIR).sort()
}

/**
 * The repository path `span` names, normalised (trailing `:line` and `#anchor` dropped), or null
 * when the span is not a path: no `/`, another extension, a placeholder or a tutorial file.
 */
export function pathOf(span) {
    const text = span
        .trim()
        .replace(/#[^/]*$/, '')
        .replace(/:\d+(-\d+)?$/, '')
    if (!text.includes('/') || !PATH_EXTENSIONS.test(text) || PLACEHOLDER.test(text)) return null
    if (BUILD_OUTPUT.test(text)) return null
    if (UPPER_PLACEHOLDER.test(text) && !UPPER_FILES.test(text)) return null
    if (TUTORIAL_PATHS.some(({ pattern }) => pattern.test(text))) return null
    return text
}

/** Whether `path` (from pathOf) names a file of the tree `files` (a Set) with its `tails`. */
export function pathExists(path, files, tails) {
    const variants = [path]
    // An import specifier ending in `.js` names its `.ts` source or its `.d.ts` declarations.
    if (path.endsWith('.js'))
        variants.push(path.replace(/\.js$/, '.ts'), path.replace(/\.js$/, '.d.ts'))
    for (const variant of variants) {
        const alias = Object.keys(ALIASES).find((prefix) => variant.startsWith(prefix))
        if (alias !== undefined) {
            if (files.has(ALIASES[alias] + variant.slice(alias.length))) return true
            continue
        }
        const clean = posix.normalize(variant)
        if (PATH_BASES.some((base) => files.has(base === '' ? clean : `${base}/${clean}`))) {
            return true
        }
        if (tails.has(clean)) return true
    }
    return false
}

/** Every proper tail of every path in `files`: `a/b/c.ts` gives `b/c.ts` and `c.ts`. */
function tailsOf(files) {
    const tails = new Set()
    for (const file of files) {
        let at = file.indexOf('/')
        while (at !== -1) {
            tails.add(file.slice(at + 1))
            at = file.indexOf('/', at + 1)
        }
    }
    return tails
}

/** The lines (1-based) inside `::: warning План` / `::: warning Plan` blocks of a page. */
export function planLinesOf(text) {
    const lines = new Set()
    let depth = 0
    text.split('\n').forEach((line, index) => {
        const trimmed = line.trim()
        if (depth === 0) {
            if (/^:::+\s*warning\s+(План|Plan)(?=\s|$)/.test(trimmed)) depth = 1
            return
        }
        lines.add(index + 1)
        if (/^:::+\s*\S/.test(trimmed)) depth++
        else if (/^:::+$/.test(trimmed)) depth--
    })
    return lines
}

/** Languages whose blocks are read for import specifiers. */
const IMPORT_LANGS = new Set(['ts', 'typescript', 'js', 'javascript', 'mjs', 'vue', 'tsx', 'jsx'])
/** The module specifiers of a line of code: `from '…'`, `import '…'`, `import('…')`. */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(?\s*)(['"])([^'"]+)\1/g
/** A comment that is the whole first line of a block: `// …`, `# …`, `/* … *\/`, `<!-- … -->`. */
const HEADING_COMMENT = /^\s*(?:\/\/|#|\/\*|<!--)\s*(.*?)\s*(?:\*\/|-->)?\s*$/
/** The VitePress code group title of an info string: ```` ```ts [file.ts] ````. */
const BLOCK_TITLE = /\[([^\]]+)\]/
/** Characters around a word of a comment or a shell line that are not part of a path. */
const WORD_EDGES = /^[('"`]+|[)'"`,;:.]+$/g

/**
 * What the fenced blocks of a page name: `{ kind: 'path', text, line }` for a word that may be a
 * repository path (pathOf decides) and `{ kind: 'specifier', text, line }` for an import specifier
 * of a code block.
 */
export function blockNamesOf(text) {
    const names = []
    const words = (value, line) => {
        for (const word of value.split(/\s+/)) {
            const clean = word.replace(WORD_EDGES, '')
            if (clean !== '') names.push({ kind: 'path', text: clean, line })
        }
    }
    for (const block of fencedBlocksOf(text)) {
        const title = BLOCK_TITLE.exec(block.info)
        if (title !== null) words(title[1], block.start)
        const first = block.lines[0]
        if (first !== undefined && !isShellBlock(block)) {
            const comment = HEADING_COMMENT.exec(first.text)
            if (comment !== null) words(comment[1], first.line)
        }
        if (isShellBlock(block)) {
            for (const { text: line, line: lineNumber } of block.lines) words(line, lineNumber)
        } else if (IMPORT_LANGS.has(block.lang)) {
            for (const { text: line, line: lineNumber } of block.lines) {
                for (const match of line.matchAll(SPECIFIER)) {
                    names.push({ kind: 'specifier', text: match[2], line: lineNumber })
                }
            }
        }
    }
    return names
}

/**
 * The workspace packages of `root` by name: `{ dir, exports, scripts }` (packages/*,
 * documentation).
 */
export function workspacePackagesOf(root) {
    const dirs = [DOCS_DIR]
    const packagesDir = join(root, 'packages')
    if (existsSync(packagesDir)) {
        for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
            if (entry.isDirectory()) dirs.push(`packages/${entry.name}`)
        }
    }
    const packages = new Map()
    for (const dir of dirs) {
        const file = join(root, dir, 'package.json')
        if (!existsSync(file)) continue
        const manifest = JSON.parse(readFileSync(file, 'utf8'))
        if (typeof manifest.name === 'string') {
            packages.set(manifest.name, {
                dir,
                exports: manifest.exports ?? null,
                scripts: manifest.scripts ?? {},
            })
        }
    }
    return packages
}

/** The file an `exports` target names: a string, or the `shared-source` / `import` / `default` condition. */
function exportTarget(target) {
    if (typeof target === 'string') return target
    if (target === null || typeof target !== 'object') return null
    for (const condition of ['shared-source', 'import', 'default']) {
        const found = exportTarget(target[condition])
        if (found !== null) return found
    }
    return null
}

/**
 * The file `subpath` (`.` or `./x`) of a package `exports` map resolves to (wildcard keys
 * included), or undefined when no key matches.
 */
export function resolveExport(exportsField, subpath) {
    const map =
        typeof exportsField === 'string' ||
        !Object.keys(exportsField ?? {}).some((key) => key.startsWith('.'))
            ? { '.': exportsField }
            : exportsField
    if (Object.hasOwn(map, subpath)) return exportTarget(map[subpath])
    for (const [key, target] of Object.entries(map)) {
        const star = key.indexOf('*')
        if (star === -1) continue
        const [prefix, suffix] = [key.slice(0, star), key.slice(star + 1)]
        if (
            subpath.length >= prefix.length + suffix.length &&
            subpath.startsWith(prefix) &&
            subpath.endsWith(suffix)
        ) {
            const match = subpath.slice(prefix.length, subpath.length - suffix.length)
            const file = exportTarget(target)
            return file === null ? null : file.replaceAll('*', match)
        }
    }
    return undefined
}

/** Extensions an import without one may stand for (Vite and the backend's tsx). */
const IMPLICIT_EXTENSIONS = ['.ts', '.vue', '.js', '/index.ts']

/**
 * Why the import specifier `specifier` of a code block names nothing, or null: an alias or
 * a workspace package subpath that does not resolve. Relative specifiers, npm packages,
 * placeholders and tutorial files are not checked.
 */
export function specifierProblem(specifier, { files, tails, packages }) {
    if (TUTORIAL_PATHS.some(({ pattern }) => pattern.test(specifier))) return null
    if (/[<>*…{}$\s]|\.\.\./.test(specifier) || UPPER_PLACEHOLDER.test(specifier)) return null
    const alias = Object.keys(ALIASES).find((prefix) => specifier.startsWith(prefix))
    if (alias !== undefined) {
        const path = pathOf(specifier)
        if (path !== null) {
            return pathExists(path, files, tails) ? null : `\`${specifier}\` does not exist`
        }
        if (PATH_EXTENSIONS.test(specifier)) return null
        const base = ALIASES[alias] + specifier.slice(alias.length)
        return IMPLICIT_EXTENSIONS.some((extension) => files.has(base + extension))
            ? null
            : `\`${specifier}\` does not exist`
    }
    const [scopeOrName, ...rest] = specifier.split('/')
    const name = scopeOrName.startsWith('@') ? `${scopeOrName}/${rest.shift() ?? ''}` : scopeOrName
    const workspacePackage = packages.get(name)
    if (workspacePackage === undefined || workspacePackage.exports === null) return null
    const subpath = rest.length === 0 ? '.' : `./${rest.join('/')}`
    const target = resolveExport(workspacePackage.exports, subpath)
    if (target === undefined) {
        return `\`${specifier}\`: no export ${subpath} in ${workspacePackage.dir}/package.json`
    }
    if (target === null) return null
    const file = posix.join(workspacePackage.dir, target)
    // A target in build output (`dist/`) exists only after a build, like a `dist/` path in prose.
    if (BUILD_OUTPUT.test(file) || TUTORIAL_PATHS.some(({ pattern }) => pattern.test(file))) {
        return null
    }
    return files.has(file) ? null : `\`${specifier}\`: ${file} does not exist`
}

/** The scripts of the workspace packages (packages/*, documentation), merged. */
function workspaceScripts(packages) {
    return new Set([...packages.values()].flatMap(({ scripts }) => Object.keys(scripts)))
}

/** Whether `lines` hold the start and the end marker of region `name` (as VitePress finds them). */
export function regionProblem(lines, name) {
    let marker = null
    for (const line of lines) {
        const trimmed = line.trim()
        if (marker === null) {
            for (const regexp of REGION_MARKERS) {
                const [full, tag, found] = regexp.exec(trimmed) ?? []
                if (full && found === name && /^[rR]egion$/.test(tag)) {
                    marker = regexp
                    break
                }
            }
        } else {
            const [full, tag, found] = marker.exec(trimmed) ?? []
            if (full && found === name && /^[Ee]nd ?[rR]egion$/.test(tag)) return null
        }
    }
    return marker === null ? `no #region ${name}` : `#region ${name} has no #endregion ${name}`
}

/** The includes of a page with their line: the file as written and the region, if any. */
export function includesOf(text) {
    const includes = []
    for (const match of text.matchAll(INCLUDE)) {
        let spec = match[1]
        // A directive inside an inline code span (`<!--@include: file#region-->`) names the
        // syntax, not a file: VitePress leaves it as it is when the file does not exist.
        const before = text.slice(text.lastIndexOf('\n', match.index) + 1, match.index)
        if (spec === '' || (before.match(/`/g) ?? []).length % 2 === 1) continue
        spec = spec.replace(/\{\d*,\d*\}$/, '')
        const region = /#([\w-]+)/.exec(spec)
        if (region !== null) spec = spec.slice(0, region.index)
        includes.push({
            raw: match[1],
            file: spec,
            region: region?.[1] ?? null,
            line: text.slice(0, match.index).split('\n').length,
        })
    }
    return includes
}

/** Why the include of page `page` is broken, or null. */
function includeProblem(root, page, include) {
    const target = include.file.startsWith('@')
        ? posix.join(DOCS_DIR, include.file.slice(include.file[1] === '/' ? 2 : 1))
        : posix.join(posix.dirname(page), include.file)
    const absolute = join(root, target)
    if (!existsSync(absolute)) return `@include ${include.raw}: ${target} does not exist`
    if (include.region === null) return null
    const problem = regionProblem(readFileSync(absolute, 'utf8').split(/\r?\n/), include.region)
    return problem === null ? null : `@include ${include.raw}: ${problem} in ${target}`
}

/** Why a snippet marker of a page is wrong: `{ line, what }`, or null. */
function snippetProblem(root, files, { path, line, block }) {
    if (block === null) return { line, what: `snippet ${path}: no code block below the marker` }
    if (!files.has(path)) {
        return { line, what: `snippet ${path}: no such file (a path from the repository root)` }
    }
    const source = readFileSync(join(root, path), 'utf8')
    const mismatch = snippetMismatch(block, source, path)
    if (mismatch === null) return null
    const anywhere = source.split(/\r?\n/).some((sourceLine) => sourceLine.trim() === mismatch.text)
    return {
        line: mismatch.line,
        what: `snippet ${path}: \`${mismatch.text}\` ${anywhere ? 'is out of order' : 'is not in the file'}`,
    }
}

/**
 * Every broken reference of the pages under `root`: `file:line — what is wrong`. `repository` is
 * the GitHub address of the template (its blob/tree links are checked); without it links are not.
 */
export function verifyContent(root, { repository } = {}) {
    const generated = isGeneratedProject(root)
    const pages = docPages(root).filter((page) => !SKIPPED_PAGES.some((s) => s.page === page))
    const problems = []
    const report = (page, line, what) => problems.push(`${page}:${line} — ${what}`)
    for (const page of pages) {
        const text = readFileSync(join(root, page), 'utf8')
        for (const include of includesOf(text)) {
            const problem = includeProblem(root, page, include)
            if (problem !== null) report(page, include.line, problem)
        }
    }
    if (generated) return problems

    const files = new Set(listFiles(root))
    const tails = tailsOf(files)
    const makefile = join(root, 'Makefile')
    const commandContext = {
        makeTargets: existsSync(makefile)
            ? makeTargetsOf(readFileSync(makefile, 'utf8'))
            : new Set(),
        packages: packagesOf(root),
    }
    const packages = workspacePackagesOf(root)
    const inWorkspace = workspaceScripts(packages)
    const resolveContext = { files, tails, packages }
    const pageProblems = []
    for (const page of pages) {
        const text = readFileSync(join(root, page), 'utf8')
        const plan = planLinesOf(text)
        const found = []
        for (const piece of commandTextsOf(text)) {
            if (plan.has(piece.line)) continue
            for (const command of commandsOf(piece.text)) {
                let problem = commandProblem(command, commandContext)
                if (problem === null) continue
                if (command.tool === 'pnpm' && command.pkg.kind === 'root') {
                    if (inWorkspace.has(command.name)) continue
                    problem = `pnpm ${command.name}: no script ${command.name} in package.json or a workspace package`
                }
                found.push({ line: piece.line, what: problem })
            }
        }
        for (const span of codeSpansOf(text)) {
            if (plan.has(span.line)) continue
            const path = pathOf(span.text)
            if (path !== null && !pathExists(path, files, tails)) {
                found.push({ line: span.line, what: `\`${span.text}\` does not exist` })
            }
        }
        for (const name of blockNamesOf(text)) {
            if (plan.has(name.line)) continue
            if (name.kind === 'specifier') {
                const problem = specifierProblem(name.text, resolveContext)
                if (problem !== null) found.push({ line: name.line, what: problem })
                continue
            }
            const path = pathOf(name.text)
            if (path !== null && !pathExists(path, files, tails)) {
                found.push({ line: name.line, what: `\`${name.text}\` does not exist` })
            }
        }
        for (const snippet of snippetsOf(text)) {
            if (plan.has(snippet.line)) continue
            const problem = snippetProblem(root, files, snippet)
            if (problem !== null) found.push(problem)
        }
        if (repository !== undefined) {
            for (const link of codeLinksOf(text, repository)) {
                if (link.path === '' || !existsSync(join(root, link.path))) {
                    found.push({ line: link.line, what: `link ${link.url} names no path` })
                }
            }
        }
        found.sort((a, b) => a.line - b.line)
        for (const { line, what } of found) pageProblems.push(`${page}:${line} — ${what}`)
    }
    return [...problems, ...pageProblems]
}
