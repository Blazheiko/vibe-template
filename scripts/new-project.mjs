// `make new-project NAME=<name> PROFILE=base|full`: a new project made from this template, in a
// directory of its own:
//
//   node scripts/new-project.mjs --name <name> --profile base|full [--dir <dir>] [--repo <owner/name>]
//                                [--git] [--no-lockfile]
//   node scripts/new-project.mjs check-names --root <dir>
//
// The project is the commit of the template checkout (`git archive HEAD`: changes not committed are
// not in it), taken out of the checkout, which is only read. In the copy:
//
// - the modules the profile (modules/profiles.json) leaves out are stripped (scripts/modules.mjs):
//   their files, slot lines and edits, their migrations (the chain of snapshot prevIds is joined
//   over them), their manifests, package dependencies and scripts, env variables;
// - POSTGRES_IMAGE in packages/backend/.env.example follows the modules left: pgvector when one
//   of them needs it, postgres:16 otherwise;
// - the template is renamed to the project (renameRules: the rule and its exceptions);
// - the registry is empty, the tools of the template itself are gone, .env has new secrets;
// - .template.json records the template (repository, commit, tag), the modules, `postgres`.
//
// With --git the project gets a Git history of its own: one commit of the whole tree.
// `check-names` lists the mentions of the template left under a directory, built output included.
//
// Documentation: documentation/en/guide/new-project.md.

import { execFileSync, spawnSync } from 'node:child_process'
import {
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { initEnv } from './env-init.mjs'
import { loadManifests, loadProfiles, MODULES_DIR, PROFILES_FILE, strip } from './modules.mjs'

const TEMPLATE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Where the template lives when the checkout has no `origin`. */
export const TEMPLATE_REPOSITORY = 'https://github.com/Blazheiko/vibe-template'
export const TEMPLATE_FILE = '.template.json'
const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const MAX_NAME = 40

const MIGRATIONS = 'packages/backend/src/drizzle/migrations'
const ENV_EXAMPLE = 'packages/backend/.env.example'
const ENV_FILE = 'packages/backend/.env'
const POSTGRES_IMAGES = { plain: 'postgres:16', pgvector: 'pgvector/pgvector:pg16' }

/**
 * The tools of the template itself, not of a project: they go. The Makefile target and the root
 * script of new-project go with them (TEMPLATE_ONLY_LINES).
 */
export const TEMPLATE_ONLY = [
    'scripts/new-project.mjs',
    'scripts/new-project.test.mjs',
    'scripts/modules.test.mjs',
    PROFILES_FILE,
]
const TEMPLATE_ONLY_LINES = [
    {
        file: 'Makefile',
        text: 'new-project: ## Create a project from this template in its own directory (NAME=<name> PROFILE=base|full, DIR=, ARGS="--repo <owner/name> --git")\n\t@node scripts/new-project.mjs --name "$(NAME)" --profile "$(PROFILE)" $(if $(DIR),--dir "$(DIR)") $(ARGS)\n\n',
    },
    { file: 'Makefile', text: ' new-project' },
    { file: 'Makefile', text: 'NAME ?=\nPROFILE ?=\nDIR ?=\n' },
    { file: 'package.json', text: '        "new-project": "node scripts/new-project.mjs",\n' },
]

// ---------------------------------------------------------------------------------------------
// The rename rule

/**
 * Where the template is named and the project keeps the name on purpose: the copyright notice of
 * the license (MIT asks to keep it), the pages about the template's author (attribution), the
 * internal history of the template (docs/: plans, decisions) and the record of the template
 * (.template.json). Paths from the project root; a folder ends with `/`.
 */
export const RENAME_EXCEPTIONS = [
    'LICENSE',
    'docs/',
    'documentation/reference/author.md',
    'documentation/en/reference/author.md',
    TEMPLATE_FILE,
]

/**
 * Built files that repeat an exception: the built author pages (their HTML and their page chunks),
 * and the local search index of the documentation, which holds the text of every page, the author
 * pages included.
 */
const BUILT_EXCEPTIONS = [
    /(^|\/)(en\/)?reference\/author\.html$/,
    /(^|\/)assets\/(en_)?reference_author\.md\.[^/]*\.js$/,
    /(^|\/)assets\/chunks\/@localSearchIndex[^/]*\.js$/,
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

/** What still names the template: its name in any spelling, or its addresses. */
const MENTION = /vibe[-_ ]template|blazheiko\.github\.io\/vibe/i

const isException = (path, exceptions) =>
    exceptions.some((entry) => (entry.endsWith('/') ? path.startsWith(entry) : path === entry))

/** Every file under `root` (paths from it), without SKIPPED_FOLDERS. */
function walkFiles(root, { skipBuilt }) {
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
function textOf(file) {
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

/**
 * The mentions of the template left under `root`: `path:line: text`, built output (dist/ and the
 * built documentation) included, the exceptions left out.
 */
export function templateMentions(root) {
    const found = []
    for (const path of walkFiles(root, { skipBuilt: false })) {
        if (isException(path, RENAME_EXCEPTIONS)) continue
        if (BUILT_EXCEPTIONS.some((pattern) => pattern.test(path))) continue
        const text = textOf(join(root, path))
        if (text === null) continue
        text.split('\n').forEach((line, index) => {
            if (MENTION.test(line)) found.push(`${path}:${String(index + 1)}: ${line.trim()}`)
        })
    }
    return found
}

// ---------------------------------------------------------------------------------------------
// The profile

/**
 * Joins the migration chain over the folders of `removed` (names in MIGRATIONS): every snapshot
 * whose prevIds named a removed one takes the prevIds of that one instead. The snapshots hold
 * diffs, so the chain without a module is the chain of the rest, as long as no later migration
 * touches the module's tables (the drift check of the project shows it otherwise).
 */
export function joinMigrationChain(root, removed) {
    const dir = join(root, MIGRATIONS)
    const read = (folder) => JSON.parse(readFileSync(join(dir, folder, 'snapshot.json'), 'utf8'))
    const replaced = new Map(
        removed.map((folder) => {
            const snapshot = read(folder)
            return [snapshot.id, snapshot.prevIds]
        }),
    )
    for (const folder of removed) rmSync(join(dir, folder), { recursive: true, force: true })
    const through = (ids) =>
        ids.flatMap((id) => (replaced.has(id) ? through(replaced.get(id)) : [id]))
    const relinked = []
    for (const folder of readdirSync(dir).sort()) {
        const file = join(dir, folder, 'snapshot.json')
        if (!existsSync(file)) continue
        const snapshot = read(folder)
        if (!snapshot.prevIds.some((id) => replaced.has(id))) continue
        snapshot.prevIds = [...new Set(through(snapshot.prevIds))]
        writeFileSync(file, JSON.stringify(snapshot, null, 2))
        relinked.push(folder)
    }
    return relinked
}

/**
 * `text` (an env example file) without the variables `names`: their lines go, and so does the
 * comment above them when no variable of its group is left. Blank lines are not doubled.
 */
export function removeEnvVariables(text, names) {
    const isVariable = (line) => /^(# ?)?[A-Z][A-Z0-9_]*=/.test(line)
    const nameOf = (line) => /^(?:# ?)?([A-Z][A-Z0-9_]*)=/.exec(line)?.[1]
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
        while (i < lines.length && lines[i].startsWith('#') && !isVariable(lines[i])) {
            comments.push(lines[i++])
        }
        const variables = []
        while (i < lines.length && isVariable(lines[i])) variables.push(lines[i++])
        const kept = variables.filter((line) => !names.includes(nameOf(line)))
        if (variables.length > 0 && kept.length === 0) continue
        out.push(...comments, ...kept)
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

/** The package dependencies and scripts of `stripped` that no module left in the project uses. */
function removePackages(root, stripped, kept) {
    const used = (file, key, item) =>
        kept.some((manifest) => manifest.packages[file]?.[key]?.includes(item) === true)
    for (const manifest of stripped) {
        for (const [file, { dependencies = [], scripts = [] }] of Object.entries(
            manifest.packages,
        )) {
            const path = join(root, file)
            const pkg = JSON.parse(readFileSync(path, 'utf8'))
            for (const dep of dependencies) {
                if (used(file, 'dependencies', dep)) continue
                delete pkg.dependencies?.[dep]
                delete pkg.devDependencies?.[dep]
            }
            for (const script of scripts) {
                if (!used(file, 'scripts', script)) delete pkg.scripts?.[script]
            }
            writeFileSync(path, `${JSON.stringify(pkg, null, 4)}\n`)
        }
    }
}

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

/**
 * Applies `profile` to the project at `root` (a copy of the template): strips the other modules
 * with everything they bring, and returns the modules left.
 */
export function applyProfile(root, profile) {
    const manifests = loadManifests(root)
    const profiles = loadProfiles(root)
    const wanted = profiles[profile]
    if (!Array.isArray(wanted)) {
        throw new Error(
            `no profile ${profile} in ${PROFILES_FILE} (${Object.keys(profiles).join(', ')})`,
        )
    }
    const kept = [...manifests.values()].filter((manifest) => wanted.includes(manifest.name))
    const stripped = [...manifests.values()].filter((manifest) => !wanted.includes(manifest.name))
    if (stripped.length > 0) {
        strip({ root, names: stripped.map((manifest) => manifest.name), manifests })
        joinMigrationChain(
            root,
            stripped.flatMap((manifest) =>
                manifest.migrations.map((path) => basename(path.replace(/\/$/, ''))),
            ),
        )
        removePackages(root, stripped, kept)
        for (const manifest of stripped) {
            if (manifest.env.file !== undefined) {
                const file = join(root, manifest.env.file)
                writeFileSync(
                    file,
                    removeEnvVariables(readFileSync(file, 'utf8'), manifest.env.variables),
                )
            }
            rmSync(join(root, MODULES_DIR, manifest.name), { recursive: true, force: true })
        }
    }
    const example = join(root, ENV_EXAMPLE)
    writeFileSync(
        example,
        setEnv(readFileSync(example, 'utf8'), 'POSTGRES_IMAGE', postgresImageFor(kept)),
    )
    return kept.map((manifest) => manifest.name)
}

// ---------------------------------------------------------------------------------------------
// The project

/** The template commit: repository, SHA, the tag on it if any, and whether the tree is dirty. */
export function templateVersion(root = TEMPLATE_ROOT) {
    const git = (...args) =>
        execFileSync('git', ['-C', root, ...args], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim()
    const tryGit = (...args) => {
        try {
            return git(...args)
        } catch {
            return ''
        }
    }
    const remote = tryGit('remote', 'get-url', 'origin')
    return {
        repository: httpsRepository(remote) ?? TEMPLATE_REPOSITORY,
        commit: git('rev-parse', 'HEAD'),
        tag: tryGit('describe', '--tags', '--exact-match', 'HEAD') || null,
        dirty: tryGit('status', '--porcelain') !== '',
    }
}

/** A Git remote as an https address without `.git`; null for one that is not GitHub-like. */
export function httpsRepository(remote) {
    const match =
        /^git@([^:]+):(.+?)(\.git)?$/.exec(remote) ??
        /^https?:\/\/([^/]+)\/(.+?)(\.git)?$/.exec(remote)
    return match === null ? null : `https://${match[1]}/${match[2]}`
}

/** The empty registry of a new project, with the schema of the template's. */
function emptyRegistries(root) {
    const list = join(root, 'feature_list.json')
    if (existsSync(list)) {
        const registry = JSON.parse(readFileSync(list, 'utf8'))
        writeFileSync(list, `${JSON.stringify({ ...registry, features: [] }, null, 4)}\n`)
    }
    const archive = join(root, 'docs/history/features-archive.json')
    if (existsSync(archive)) {
        const index = {
            note: 'Index of finished (done or cancelled) features: id, name, status, PRs and one line of evidence. Ids stay reserved: a new feature takes the next id after the highest one here, in feature_list.json and in open PRs.',
            features: [],
        }
        writeFileSync(archive, `${JSON.stringify(index, null, 4)}\n`)
    }
    rmSync(join(root, 'feature-state'), { recursive: true, force: true })
}

/** Takes the tools of the template itself out of the project. */
function removeTemplateTools(root) {
    for (const path of TEMPLATE_ONLY) rmSync(join(root, path), { recursive: true, force: true })
    for (const { file, text } of TEMPLATE_ONLY_LINES) {
        const path = join(root, file)
        const before = readFileSync(path, 'utf8')
        if (!before.includes(text))
            throw new Error(`${file} no longer holds ${JSON.stringify(text)}`)
        writeFileSync(path, before.replace(text, ''))
    }
}

/** Why `dir` cannot take a project; null when it can (absent or empty, outside the template). */
export function targetProblem(dir, templateRoot = TEMPLATE_ROOT) {
    const fromTemplate = relative(resolve(templateRoot), resolve(dir))
    if (fromTemplate === '' || (!fromTemplate.startsWith('..') && !isAbsolute(fromTemplate))) {
        return `${dir} is inside the template checkout: choose a directory outside it`
    }
    if (existsSync(dir) && (!statSync(dir).isDirectory() || readdirSync(dir).length > 0)) {
        return `${dir} exists and is not an empty directory`
    }
    return null
}

/** The files Prettier checks in `make check` (format:check of the root package.json). */
const FORMATTED = /\.(ts|tsx|js|mjs|vue|json|md|css)$/

/**
 * Formats `paths` of the project with the template's Prettier and the project's settings: a
 * renamed table or a rewritten JSON file keeps `make check` (format:check) green.
 */
function formatFiles(root, templateRoot, paths, log) {
    const prettier = join(templateRoot, 'node_modules/prettier/bin/prettier.cjs')
    const files = [...new Set(paths)].filter(
        (path) => FORMATTED.test(path) && existsSync(join(root, path)),
    )
    if (!existsSync(prettier)) {
        log(
            'Prettier is not installed in the template (pnpm install): run `pnpm format` in the project.',
        )
        return
    }
    const result = spawnSync(
        process.execPath,
        [prettier, '--write', '--log-level', 'warn', ...files],
        {
            cwd: root,
            stdio: ['ignore', 'ignore', 'inherit'],
        },
    )
    if (result.status !== 0) throw new Error('prettier --write failed in the project')
}

const run = (command, args, cwd) => {
    const result = spawnSync(command, args, { cwd, stdio: 'inherit' })
    return result.status === 0
}

/**
 * Makes the project: { dir, modules, template, secrets }. `log` gets progress lines. Reads the
 * template checkout only; writes only under `dir`.
 */
export function newProject({
    name,
    profile,
    dir,
    repo = `your-org/${name}`,
    git = false,
    lockfile = true,
    templateRoot = TEMPLATE_ROOT,
    log = () => undefined,
}) {
    if (!NAME.test(name ?? '') || name.length > MAX_NAME) {
        throw new Error(
            `NAME must be kebab-case, up to ${String(MAX_NAME)} characters (acme, acme-shop): got ${JSON.stringify(name)}`,
        )
    }
    if (!REPO.test(repo)) throw new Error(`--repo must be <owner>/<name>: got ${repo}`)
    const profiles = loadProfiles(templateRoot)
    if (!Array.isArray(profiles[profile])) {
        throw new Error(
            `PROFILE must be one of ${Object.keys(profiles).join(', ')}: got ${JSON.stringify(profile)}`,
        )
    }
    const target = resolve(dir ?? join(dirname(resolve(templateRoot)), name))
    const problem = targetProblem(target, templateRoot)
    if (problem !== null) throw new Error(problem)

    const template = templateVersion(templateRoot)
    if (template.dirty) {
        log(
            `The template checkout has uncommitted changes: the project is made from ${template.commit} without them.`,
        )
    }
    const created = !existsSync(target)
    mkdirSync(target, { recursive: true })
    try {
        return makeProject({
            name,
            profile,
            repo,
            git,
            lockfile,
            templateRoot,
            log,
            target,
            template,
        })
    } catch (error) {
        if (error instanceof Unfinished) throw error
        // A half-made project would block the next run (the target must be empty): it goes.
        if (created) rmSync(target, { recursive: true, force: true })
        else
            for (const entry of readdirSync(target))
                rmSync(join(target, entry), { recursive: true, force: true })
        throw error
    }
}

/** A failure after the project is complete: the project stays for the user to finish by hand. */
class Unfinished extends Error {}

function makeProject({ name, profile, repo, git, lockfile, templateRoot, log, target, template }) {
    log(`Copying ${template.commit.slice(0, 12)} into ${target}`)
    const archive = spawnSync('git', ['-C', templateRoot, 'archive', '--format=tar', 'HEAD'], {
        maxBuffer: 1024 * 1024 * 1024,
    })
    if (archive.status !== 0) throw new Error(`git archive failed: ${String(archive.stderr)}`)
    const untar = spawnSync('tar', ['-x', '-C', target], { input: archive.stdout })
    if (untar.status !== 0) throw new Error(`tar failed: ${String(untar.stderr)}`)

    log(`Applying the profile ${profile}`)
    const modules = applyProfile(target, profile)
    removeTemplateTools(target)
    emptyRegistries(target)

    log('Renaming the template')
    const renamed = applyRename(target, renameRules({ name, repo }))

    const record = {
        template: { repository: template.repository, commit: template.commit, tag: template.tag },
        profile,
        modules,
        postgres: 'compose',
    }
    writeFileSync(join(target, TEMPLATE_FILE), `${JSON.stringify(record, null, 4)}\n`)
    formatFiles(
        target,
        templateRoot,
        [
            ...renamed,
            TEMPLATE_FILE,
            'feature_list.json',
            'docs/history/features-archive.json',
            'package.json',
            'packages/backend/package.json',
        ],
        log,
    )

    const env = initEnv(join(target, ENV_FILE), join(target, ENV_EXAMPLE))
    if (env.created) {
        const file = join(target, ENV_FILE)
        let text = readFileSync(file, 'utf8')
        text = setEnv(text, 'APP_NAME', name)
        text = setEnv(text, 'REDIS_PREFIX', `${name.slice(0, 31)}:`)
        writeFileSync(file, text, { mode: 0o600 })
    }

    if (lockfile) {
        log('Updating pnpm-lock.yaml to the packages of the profile (pnpm install --lockfile-only)')
        if (!run('pnpm', ['install', '--lockfile-only', '--prefer-offline'], target)) {
            // A commit now would hold a lockfile that does not match the package.json files.
            if (git) {
                throw new Unfinished(
                    `pnpm install --lockfile-only failed: the project in ${target} is made but not ` +
                        'committed; run `pnpm install` there, then `git init` and commit.',
                )
            }
            log(
                'pnpm install --lockfile-only failed: run `pnpm install` in the project before committing.',
            )
        }
    }
    if (git) {
        log('Creating the Git history of the project')
        const ok =
            run('git', ['init', '--quiet', '--initial-branch=main'], target) &&
            run('git', ['add', '--all'], target) &&
            run(
                'git',
                [
                    'commit',
                    '--quiet',
                    '--message',
                    `Create ${name} from ${template.repository} at ${template.commit.slice(0, 12)} (${profile})`,
                ],
                target,
            )
        if (!ok) {
            throw new Unfinished(
                `git init / commit failed in ${target} (are git user.name and user.email set?): ` +
                    'the project is made; commit it by hand.',
            )
        }
    }
    return { dir: target, modules, template, secrets: env.created ? env.values : undefined }
}

// ---------------------------------------------------------------------------------------------
// Command line

const USAGE = `Usage:
  make new-project NAME=<name> PROFILE=base|full [DIR=<dir>] [ARGS="--repo <owner/name> --git"]
  node scripts/new-project.mjs --name <name> --profile base|full [--dir <dir>] [--repo <owner/name>]
                               [--git] [--no-lockfile]
  node scripts/new-project.mjs check-names --root <dir>

A project made from this template in its own directory (by default next to the checkout, named
NAME); the checkout is only read. Docs: documentation/en/guide/new-project.md`

export function parseArgs(argv) {
    const options = { command: 'create', git: false, lockfile: true }
    const rest = [...argv]
    if (rest[0] === 'check-names') {
        options.command = 'check-names'
        rest.shift()
    }
    const values = {
        '--name': 'name',
        '--profile': 'profile',
        '--dir': 'dir',
        '--repo': 'repo',
        '--root': 'root',
    }
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]
        if (arg in values) {
            const value = rest[++i]
            if (value === undefined || value.startsWith('--'))
                throw new Error(`${arg} needs a value`)
            options[values[arg]] = value
        } else if (arg === '--git') options.git = true
        else if (arg === '--no-lockfile') options.lockfile = false
        else if (arg === '--help' || arg === '-h') options.command = 'help'
        else throw new Error(`unknown argument ${arg}`)
    }
    return options
}

function main() {
    const options = parseArgs(process.argv.slice(2))
    if (options.command === 'help') {
        console.log(USAGE)
        return
    }
    if (options.command === 'check-names') {
        if (options.root === undefined) throw new Error('check-names needs --root <dir>')
        const found = templateMentions(resolve(options.root))
        if (found.length > 0) {
            console.error(
                `The template is still named in ${options.root}:\n  ${found.join('\n  ')}`,
            )
            process.exit(1)
        }
        console.log(`check-names: no mention of the template in ${options.root}`)
        return
    }
    if (options.name === undefined || options.profile === undefined) {
        console.error(USAGE)
        process.exit(1)
    }
    const result = newProject({
        name: options.name,
        profile: options.profile,
        dir: options.dir === '' ? undefined : options.dir,
        repo: options.repo,
        git: options.git,
        lockfile: options.lockfile,
        log: (line) => console.log(line),
    })
    console.log('')
    console.log(`Created ${result.dir}`)
    console.log(`  profile ${options.profile}, modules: ${result.modules.join(', ') || 'none'}`)
    console.log(
        `  template ${result.template.repository} at ${result.template.commit}` +
            (result.template.tag === null ? '' : ` (${result.template.tag})`),
    )
    if (result.secrets !== undefined) {
        console.log('  packages/backend/.env: new APP_KEY and MFA_ENCRYPTION_KEYS; demo accounts:')
        console.log(
            `    admin  ${result.secrets.SEED_ADMIN_EMAIL}  ${result.secrets.SEED_ADMIN_PASSWORD}`,
        )
        console.log(
            `    user   ${result.secrets.SEED_USER_EMAIL}  ${result.secrets.SEED_USER_PASSWORD}`,
        )
    }
    console.log('')
    console.log('Next: cd into it, then make setup, make services-up, make db-create db-migrate,')
    console.log('make db-seed ARGS=--demo and make dev (documentation/en/guide/new-project.md).')
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
    try {
        main()
    } catch (error) {
        console.error(error instanceof Error ? error.message : error)
        process.exit(1)
    }
}
