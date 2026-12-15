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
// - .template.json records the template (repository, commit, the tree of the copy, tag), the
//   modules, `postgres`.
//
// With --git the project gets a Git history of its own: one commit of the whole tree.
//
// --in-place turns a fresh copy of the template made by GitHub's "Use this template" (one root
// commit, nothing changed) into the project, in that checkout: the template commit it came from is
// found by its tree in the template repository (--template-repo, the default the public one), so
// .template.json names a commit template:add can fetch (--template-commit: a full SHA). The checkout of
// the template itself (its history has more than one commit) and a shallow clone are refused. The
// project replaces the tracked files all or none; a local untracked or ignored file in its way stops
// it before any change, but for packages/backend/.env, which is kept (POSTGRES_IMAGE set to the
// profile's). A path it cannot write is refused before any change too; a failure half-way puts
// every file back.
// `check-names` lists the mentions of the template left under a directory, built output included.
//
// Documentation: documentation/en/guide/new-project.md.

import { execFileSync, spawnSync } from 'node:child_process'
import {
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { applyPlan } from './change-plan.mjs'
import { initEnv } from './env-init.mjs'
import { loadManifests, loadProfiles, MODULES_DIR, PROFILES_FILE, strip } from './modules.mjs'
import {
    applyRename,
    ENV_EXAMPLE,
    ENV_FILE,
    envHas,
    isException,
    MIGRATIONS,
    postgresImageFor,
    removeEnvVariables,
    RENAME_EXCEPTIONS,
    renameRules,
    setEnv,
    TEMPLATE_FILE,
    textOf,
    walkFiles,
} from './template-project.mjs'

export {
    applyRename,
    postgresImageFor,
    removeEnvVariables,
    RENAME_EXCEPTIONS,
    renameRules,
    setEnv,
    TEMPLATE_FILE,
}
export { titleOf } from './template-project.mjs'

const TEMPLATE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Where the template lives when the checkout has no `origin`. */
export const TEMPLATE_REPOSITORY = 'https://github.com/Blazheiko/vibe-template'
const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const MAX_NAME = 40

/**
 * The tools of the template itself, not of a project: they go. The Makefile target and the root
 * script of new-project go with them (TEMPLATE_ONLY_LINES).
 */
export const TEMPLATE_ONLY = [
    'scripts/new-project.mjs',
    'scripts/new-project.test.mjs',
    'scripts/modules.test.mjs',
    'scripts/template-add.test.mjs',
    PROFILES_FILE,
    // The nightly run of the profiles: it makes projects from the template.
    '.github/workflows/profiles.yml',
    '.github/scripts/profiles.sh',
    '.github/scripts/profile-sign-in.mjs',
    '.github/scripts/schema-catalog.sql',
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
 * Built files that repeat an exception: the built author pages (their HTML and their page chunks),
 * and the local search index of the documentation, which holds the text of every page, the author
 * pages included.
 */
const BUILT_EXCEPTIONS = [
    /(^|\/)(en\/)?reference\/author\.html$/,
    /(^|\/)assets\/(en_)?reference_author\.md\.[^/]*\.js$/,
    /(^|\/)assets\/chunks\/@localSearchIndex[^/]*\.js$/,
]

/** What still names the template: its name in any spelling, or its addresses. */
const MENTION = /vibe[-_ ]template|blazheiko\.github\.io\/vibe/i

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
        tree: git('rev-parse', 'HEAD^{tree}'),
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
    version,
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

    const template = version ?? templateVersion(templateRoot)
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
        // `tree`: the tree of the copy the project was made from; template:add checks the commit
        // it takes the modules from against it.
        template: {
            repository: template.repository,
            commit: template.commit,
            tree: template.tree,
            tag: template.tag,
        },
        // The rename rule of the project: template:add renames the module files it brings.
        project: { name, repository: repo },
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
// A copy made by "Use this template"

const gitIn = (root, args, options = {}) =>
    spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', ...options })

/**
 * Why the checkout at `root` cannot be turned into a project in place; null when it can: a Git
 * work tree with one commit (what GitHub's "Use this template" makes) and nothing changed.
 */
export function inPlaceProblem(root) {
    const shallow = gitIn(root, ['rev-parse', '--is-shallow-repository'])
    if (shallow.status !== 0) return `${root} is not a Git checkout with a commit`
    // A shallow clone of the template shows one commit too: its history cannot tell it from a copy.
    if (shallow.stdout.trim() === 'true') {
        return (
            `${root} is a shallow clone (git clone --depth): --in-place needs the whole history ` +
            'to tell a fresh copy from the template. Clone the repository again without --depth.'
        )
    }
    const count = gitIn(root, ['rev-list', '--count', 'HEAD'])
    if (count.status !== 0) return `${root} is not a Git checkout with a commit`
    if (count.stdout.trim() !== '1') {
        return (
            `${root} has ${count.stdout.trim()} commits: --in-place takes a fresh copy made by ` +
            '"Use this template" (one commit). For the template checkout itself use new-project ' +
            'without --in-place.'
        )
    }
    const status = gitIn(root, ['status', '--porcelain'])
    if (status.stdout.trim() !== '')
        return `${root} has uncommitted changes: commit or drop them first`
    return null
}

/** A full commit SHA: what .template.json records and template:add accepts. */
const FULL_SHA = /^[0-9a-f]{40}$/

/** A template repository given as a local path, resolved against `root`; a URL as it is. */
const repositoryFrom = (root, repository) =>
    /^[a-z][a-z0-9+.-]*:\/\//i.test(repository) || /^[^/]+@[^/:]+:/.test(repository)
        ? repository
        : resolve(root, repository)

/**
 * The commit of `templateRepository` (a URL or a path) whose tree is the tree of HEAD at `root`:
 * the template commit the copy was made from. Fetches the template's default branch (the last
 * `depth` commits) into a temporary repository: the checkout's object store and history are not
 * touched (a fetch with --depth would make it shallow). Null when none matches.
 */
export function findTemplateCommit(root, templateRepository, { depth = 500 } = {}) {
    const tree = gitIn(root, ['rev-parse', 'HEAD^{tree}']).stdout.trim()
    const store = mkdtempSync(join(tmpdir(), 'new-project-template-'))
    try {
        gitIn(store, ['init', '--quiet', '--bare'])
        const fetched = gitIn(store, [
            'fetch',
            '--quiet',
            '--no-tags',
            `--depth=${String(depth)}`,
            repositoryFrom(root, templateRepository),
            'HEAD',
        ])
        if (fetched.status !== 0) {
            throw new Error(
                `cannot fetch ${templateRepository}: ${fetched.stderr.trim()} (check the network, ` +
                    'or pass --template-commit <sha>)',
            )
        }
        const listed = gitIn(store, [
            'rev-list',
            '--format=%H %T',
            '--no-commit-header',
            'FETCH_HEAD',
        ])
        for (const line of listed.stdout.split('\n')) {
            const [commit, commitTree] = line.trim().split(' ')
            if (commitTree === tree) return commit
        }
        return null
    } finally {
        rmSync(store, { recursive: true, force: true })
    }
}

/** The value of `name` in env file text; undefined when it is not set. */
const envValue = (text, name) => new RegExp(`^${name}=(.*)$`, 'm').exec(text)?.[1]

/**
 * A kept local .env made to match the project:
 * - POSTGRES_IMAGE is the profile's, the one of the project's .env.example (Compose reads .env: a
 *   base project must not run the pgvector image of the template);
 * - a variable whose value is still the default of the template's .env.example
 *   (`templateExample`) takes the project's default (PGSQL_DB_NAME renamed to the project);
 * - APP_NAME and REDIS_PREFIX, when the file has none, are the project's, as in a new .env.
 * Every other line stays: the secrets (generated, never the empty defaults) and the values set by
 * hand. Answers the text and the changes, with no value but the image.
 */
export function reconcileEnv(text, projectExample, projectEnv, templateExample = '') {
    let next = text
    const changes = []
    const image = envValue(projectExample, 'POSTGRES_IMAGE')
    const current = envValue(text, 'POSTGRES_IMAGE')
    if (image !== undefined && current !== image) {
        next = setEnv(next, 'POSTGRES_IMAGE', image)
        changes.push(`POSTGRES_IMAGE=${image} (was ${current ?? 'not set'})`)
    }
    for (const [, name, value] of projectExample.matchAll(/^([A-Z][A-Z0-9_]*)=(.*)$/gm)) {
        if (name === 'POSTGRES_IMAGE') continue
        const local = envValue(next, name)
        const templateDefault = envValue(templateExample, name)
        if (local === undefined || local === value || local !== templateDefault) continue
        next = setEnv(next, name, value)
        changes.push(`${name} (the template's default) set to the project's`)
    }
    for (const name of ['APP_NAME', 'REDIS_PREFIX']) {
        const value = envValue(projectEnv, name)
        if (value === undefined || envHas(text, name)) continue
        next = setEnv(next, name, value)
        changes.push(`${name} added`)
    }
    return { text: next, changes }
}

/** Every file under `dir`, as paths relative to it. */
function filesOf(dir) {
    const found = []
    const walk = (rel) => {
        for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
            const path = rel === '' ? entry.name : `${rel}/${entry.name}`
            if (entry.isDirectory()) walk(path)
            else found.push(path)
        }
    }
    walk('')
    return found.sort()
}

/**
 * The replacement of the tracked files of the checkout `root` by the project in `project`, built
 * without changing anything: `writes` (each file of the project with its bytes and mode),
 * `deletes` (the tracked files the project has not) and `conflicts`, the local files Git does not
 * track (untracked or ignored) that a write would overwrite or that block a folder of the project.
 * An existing packages/backend/.env is not a conflict: it is `envKept`, and the project's is not
 * written; `envChanges` names what reconcileEnv changes in it (then it is among the writes).
 */
export function replacementPlan(root, project) {
    const tracked = new Set(gitIn(root, ['ls-files', '-z']).stdout.split('\0').filter(Boolean))
    const local = (path) => {
        try {
            return lstatSync(join(root, path))
        } catch {
            return null
        }
    }
    // A folder that holds anything but tracked files (an ignored file, an empty folder) stays.
    const holdsLocal = (dir) =>
        readdirSync(join(root, dir), { withFileTypes: true }).some((entry) => {
            const path = `${dir}/${entry.name}`
            if (!entry.isDirectory()) return !tracked.has(path)
            return readdirSync(join(root, path)).length === 0 || holdsLocal(path)
        })
    const files = filesOf(project)
    const conflicts = []
    const writes = []
    const seenFolders = new Set()
    let envKept = false
    let envChanges = []
    for (const path of files) {
        const parts = path.split('/')
        for (let i = 1; i < parts.length; i++) {
            const folder = parts.slice(0, i).join('/')
            if (seenFolders.has(folder)) continue
            seenFolders.add(folder)
            const stat = local(folder)
            if (stat !== null && !stat.isDirectory() && !tracked.has(folder)) {
                conflicts.push(`${folder}: a local file where the project has a folder`)
            }
        }
        const stat = local(path)
        if (stat !== null && !tracked.has(path)) {
            if (path === ENV_FILE && stat.isFile()) {
                envKept = true
                const before = readFileSync(join(root, path), 'utf8')
                const reconciled = reconcileEnv(
                    before,
                    readFileSync(join(project, ENV_EXAMPLE), 'utf8'),
                    readFileSync(join(project, ENV_FILE), 'utf8'),
                    readFileSync(join(root, ENV_EXAMPLE), 'utf8'),
                )
                envChanges = reconciled.changes
                if (reconciled.text !== before) {
                    writes.push({ path, text: reconciled.text, mode: stat.mode & 0o7777 })
                }
                continue
            }
            if (!stat.isDirectory()) {
                conflicts.push(`${path}: a local file the project would overwrite`)
            } else if (holdsLocal(path)) {
                conflicts.push(`${path}/: a local folder where the project has a file`)
            }
        }
        const file = join(project, path)
        writes.push({ path, bytes: readFileSync(file), mode: statSync(file).mode & 0o7777 })
    }
    const kept = new Set(files)
    const deletes = [...tracked].filter((path) => !kept.has(path)).sort()
    return { writes, deletes, conflicts, envKept, envChanges }
}

/**
 * Turns the fresh copy at `root` into the project, in place: the project is made from the copy's
 * HEAD in a temporary directory (newProject), with .template.json naming the template commit
 * (`templateCommit`: a full SHA), then it replaces the tracked files of the checkout all or none
 * (replacementPlan, applyPlan): local untracked and ignored files (`node_modules`, an existing
 * packages/backend/.env) and `.git` stay, and one in the way of the project stops it before any
 * change. Nothing is committed: run `pnpm install` (the lockfile follows the profile), commit.
 * `faultAt` fails the replacement before that step: the test of the undo.
 */
export function newProjectInPlace({
    name,
    profile,
    root,
    repo,
    templateRepository = TEMPLATE_REPOSITORY,
    templateCommit,
    lockfile = true,
    log = () => undefined,
    faultAt,
}) {
    if (templateCommit !== undefined && !FULL_SHA.test(templateCommit)) {
        throw new Error(
            '--template-commit must be the full 40-character SHA of the template commit (git ' +
                `rev-parse <commit> in a template checkout): got ${JSON.stringify(templateCommit)}`,
        )
    }
    const problem = inPlaceProblem(root)
    if (problem !== null) throw new Error(problem)
    let commit = templateCommit
    if (commit === undefined) {
        log(`Finding the template commit of this copy in ${templateRepository}`)
        commit = findTemplateCommit(root, templateRepository)
        if (commit === null) {
            throw new Error(
                `no commit of ${templateRepository} has the tree of this copy: pass ` +
                    '--template-commit <sha> (the template commit it was made from)',
            )
        }
    }
    const own = httpsRepository(gitIn(root, ['remote', 'get-url', 'origin']).stdout.trim())
    const work = mkdtempSync(join(tmpdir(), 'new-project-in-place-'))
    try {
        const target = join(work, name)
        const result = newProject({
            name,
            profile,
            dir: target,
            repo: repo ?? (own === null ? `your-org/${name}` : own.split('/').slice(-2).join('/')),
            lockfile,
            templateRoot: root,
            version: {
                repository: httpsRepository(templateRepository) ?? templateRepository,
                commit,
                tree: gitIn(root, ['rev-parse', 'HEAD^{tree}']).stdout.trim(),
                tag: null,
                dirty: false,
            },
            log,
        })
        // The tracked files go (and the folders they leave empty) and the project's are written,
        // all or none; local untracked and ignored files (node_modules, .env) and `.git` stay.
        const plan = replacementPlan(root, target)
        if (plan.conflicts.length > 0) {
            throw new Error(
                `nothing was changed: local files that Git does not track are in the way of the ` +
                    `project in ${root}:\n  ${plan.conflicts.join('\n  ')}\nMove or remove them, ` +
                    'then run the command again.',
            )
        }
        log(`Replacing the files of ${root} with the project`)
        applyPlan(
            root,
            { writes: plan.writes, deletes: plan.deletes, prune: plan.deletes },
            { label: `Replacing the files of ${root}`, deletesFirst: true, faultAt },
        )
        if (plan.envKept) {
            log(
                plan.envChanges.length === 0
                    ? `${ENV_FILE} exists: kept as it is, no new secrets written.`
                    : `${ENV_FILE} exists: kept, no new secrets written; changed for the project: ` +
                          plan.envChanges.join(', '),
            )
        }
        return { ...result, dir: root, secrets: plan.envKept ? undefined : result.secrets }
    } finally {
        rmSync(work, { recursive: true, force: true })
    }
}

// ---------------------------------------------------------------------------------------------
// Command line

const USAGE = `Usage:
  make new-project NAME=<name> PROFILE=base|full [DIR=<dir>] [ARGS="--repo <owner/name> --git"]
  node scripts/new-project.mjs --name <name> --profile base|full [--dir <dir>] [--repo <owner/name>]
                               [--git] [--no-lockfile]
  node scripts/new-project.mjs --in-place --name <name> --profile base|full [--repo <owner/name>]
                               [--template-repo <url|path>] [--template-commit <sha>]
  node scripts/new-project.mjs check-names --root <dir>

--in-place: in a fresh copy made by GitHub's "Use this template", that checkout becomes the project.

A project made from this template in its own directory (by default next to the checkout, named
NAME); the checkout is only read. Docs: documentation/en/guide/new-project.md`

export function parseArgs(argv) {
    const options = { command: 'create', git: false, lockfile: true, inPlace: false }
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
        '--template-repo': 'templateRepository',
        '--template-commit': 'templateCommit',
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
        else if (arg === '--in-place') options.inPlace = true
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
    if (options.inPlace && (options.dir !== undefined || options.git)) {
        throw new Error('--in-place makes the project in this checkout: no --dir, no --git')
    }
    const result = options.inPlace
        ? newProjectInPlace({
              name: options.name,
              profile: options.profile,
              root: TEMPLATE_ROOT,
              repo: options.repo,
              templateRepository: options.templateRepository,
              templateCommit: options.templateCommit,
              lockfile: options.lockfile,
              log: (line) => console.log(line),
          })
        : newProject({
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
        console.log(
            '  packages/backend/.env: new APP_KEY, MFA_ENCRYPTION_KEYS, QUEUE_PAYLOAD_KEYS and QUEUE_DEDUPE_KEY; demo accounts:',
        )
        console.log(
            `    admin  ${result.secrets.SEED_ADMIN_EMAIL}  ${result.secrets.SEED_ADMIN_PASSWORD}`,
        )
        console.log(
            `    user   ${result.secrets.SEED_USER_EMAIL}  ${result.secrets.SEED_USER_PASSWORD}`,
        )
    }
    console.log('')
    if (options.inPlace) console.log('Review the changes, then commit them (git add --all).')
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
