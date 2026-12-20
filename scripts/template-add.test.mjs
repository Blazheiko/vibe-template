import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { newProject } from './new-project.mjs'
import {
    PGSQL_PASSWORD_BLANK_ERROR,
    databaseSettings,
    nextStamp,
    nextSteps,
    orderByRequires,
    parseArgs,
    pgvectorCase,
    pgvectorProblem,
    readRecord,
    templateAdd,
} from './template-add.mjs'
import { addEnvVariables, envGroupsOf, removeEnvVariables } from './template-project.mjs'

// template:add in projects new-project makes from this template (its HEAD commit), with a fake
// drizzle-kit (the real one runs in the acceptance of documentation/en/guide/template-add.md) and
// a fake database probe; the parts on small fixtures.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MIGRATIONS = 'packages/backend/src/drizzle/migrations'

const read = (root, path) => readFileSync(join(root, path), 'utf8')
const writeJson = (root, path, value) =>
    writeFileSync(join(root, path), `${JSON.stringify(value, null, 4)}\n`)

/** Every file of `root` (Git and node_modules left out) with the hash of its bytes. */
function treeOf(root) {
    const files = {}
    const walk = (rel) => {
        for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
            const path = rel === '' ? entry.name : `${rel}/${entry.name}`
            if (entry.name === 'node_modules' || entry.name === '.git') continue
            if (entry.isDirectory()) walk(path)
            else
                files[path] = createHash('sha256')
                    .update(readFileSync(join(root, path)))
                    .digest('hex')
        }
    }
    walk('')
    return files
}

/**
 * A drizzle-kit stand-in: the drift run writes nothing (or `drift`), a named run writes
 * `<stamp>_<name>` with one CREATE TABLE.
 */
function fakeKit({ drift = false } = {}) {
    const runs = []
    let second = 0
    const kit = ({ out, name, custom = false }) => {
        runs.push({ name, custom })
        if (name === undefined && !drift) return { status: 0, stdout: '', stderr: '' }
        const stamp = `2099010100000${String(second++)}`
        const folder = join(out, `${stamp}_${name ?? 'drift'}`)
        mkdirSync(folder, { recursive: true })
        writeFileSync(join(folder, 'migration.sql'), `CREATE TABLE "t_${name ?? 'drift'}" ();\n`)
        writeFileSync(join(folder, 'snapshot.json'), '{}\n')
        return { status: 0, stdout: '', stderr: '' }
    }
    return Object.assign(kit, { runs })
}

let made = null
/** A base and a full project of HEAD, made once (new-project takes a few seconds). */
function projects() {
    if (made !== null) return made
    const dir = mkdtempSync(join(tmpdir(), 'template-add-test-'))
    process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
    const base = join(dir, 'base')
    const full = join(dir, 'full')
    newProject({ name: 'acme', profile: 'base', dir: base, lockfile: false })
    newProject({ name: 'acme', profile: 'full', dir: full, lockfile: false })
    made = { dir, base, full }
    return made
}

/** A copy of the base project to change, with the template's packages (Prettier) linked in. */
function baseCopy(change = () => undefined) {
    const { dir, base } = projects()
    const copy = mkdtempSync(join(dir, 'copy-'))
    cpSync(base, copy, { recursive: true })
    symlinkSync(join(ROOT, 'node_modules'), join(copy, 'node_modules'), 'dir')
    change(copy)
    return copy
}

const quiet = { from: ROOT, log: () => undefined }

/**
 * A test on a generated project takes seconds (about 35 s for the suite on a loaded machine);
 * the limit turns a hang into a failure instead of stalling `make check`.
 */
const PROJECT_TEST = { timeout: 300_000 }

test('add support alone stops on requires, before any change', PROJECT_TEST, async () => {
    const root = baseCopy()
    const before = treeOf(root)
    await assert.rejects(
        templateAdd({ root, names: ['support'], kit: fakeKit(), ...quiet }),
        /Refusing to add support; nothing was changed[\s\S]*support requires ai/,
    )
    assert.deepEqual(treeOf(root), before)
})

test(
    'add every module of full: the files of a full project, a migration per module with tables',
    PROJECT_TEST,
    async () => {
        const root = baseCopy()
        const kit = fakeKit()
        const result = await templateAdd({
            root,
            names: ['support', 'ai', 'oauth', 'push', 'pwa', 'sentry', 'themes'],
            kit,
            ...quiet,
        })
        assert.deepEqual(
            result.modules,
            ['ai', 'support', 'oauth', 'pwa', 'push', 'sentry', 'themes'],
            'the order of requires',
        )
        assert.deepEqual(
            kit.runs.map((run) => run.name),
            [undefined, 'ai_module', 'support_module', 'oauth_module', 'push_module'],
            'the drift check first, then a migration per module with tables (sentry has none)',
        )

        // Every file is the one of a full project, but the migrations (new ones, with today's
        // stamps), the manifests that name them (a module without tables keeps its own), the
        // record and the lockfile (pnpm install).
        const { full } = projects()
        const got = treeOf(root)
        const want = treeOf(full)
        const migration = (path) =>
            path.startsWith(`${MIGRATIONS}/`) && /_(ai|support|oauth|push)_module\//.test(path)
        // A base migration after the module migrations (the jobs table) links, in the project made
        // from base, to the migration before it in that chain: its snapshot differs in prevIds only.
        const withoutPrevIds = (dir, path) => {
            const { prevIds: _prevIds, ...rest } = JSON.parse(readFileSync(join(dir, path), 'utf8'))
            return JSON.stringify(rest)
        }
        const relinked = (path) =>
            path.startsWith(`${MIGRATIONS}/`) &&
            path.endsWith('/snapshot.json') &&
            got[path] !== undefined &&
            want[path] !== undefined &&
            withoutPrevIds(root, path) === withoutPrevIds(full, path)
        const differs = [...new Set([...Object.keys(got), ...Object.keys(want)])]
            .filter((path) => got[path] !== want[path])
            .filter((path) => !migration(path) && !relinked(path))
            .sort()
        assert.deepEqual(differs, [
            '.template.json',
            'modules/ai/module.json',
            'modules/oauth/module.json',
            'modules/push/module.json',
            'modules/support/module.json',
            'packages/backend/.env',
        ])

        // Every module's manifest is there, a module without tables (no migration) included.
        for (const name of result.modules) {
            assert.equal(existsSync(join(root, 'modules', name, 'module.json')), true, name)
        }
        const record = JSON.parse(read(root, '.template.json'))
        assert.deepEqual(record.modules, [
            'ai',
            'oauth',
            'push',
            'pwa',
            'sentry',
            'support',
            'themes',
        ])
        assert.equal(record.profile, 'base', 'the profile stays the starting set')
        assert.match(
            read(root, 'packages/backend/.env'),
            /^POSTGRES_IMAGE=pgvector\/pgvector:1\.0\.0-pg16-trixie$/m,
        )
        assert.match(
            read(root, 'packages/backend/.env.example'),
            /^POSTGRES_IMAGE=pgvector\/pgvector:1\.0\.0-pg16-trixie$/m,
        )

        const folders = readdirSync(join(root, MIGRATIONS)).sort()
        const [ai, support, oauth, push] = folders.slice(-4)
        assert.match(oauth, /^2099\d{10}_oauth_module$/)
        assert.match(push, /^2099\d{10}_push_module$/)
        assert.match(ai, /^2099\d{10}_ai_module$/)
        assert.match(support, /^2099\d{10}_support_module$/)
        const manifest = JSON.parse(read(root, 'modules/support/module.json'))
        assert.deepEqual(manifest.migrations, [`${MIGRATIONS}/${support}/`])
        const fullManifest = JSON.parse(read(full, 'modules/support/module.json'))
        assert.deepEqual({ ...manifest, migrations: [] }, { ...fullManifest, migrations: [] })
        // The own SQL of support (pgvector) comes first in its migration.
        const sql = read(root, `${MIGRATIONS}/${support}/migration.sql`)
        assert.ok(
            sql.startsWith(
                read(root, 'packages/backend/src/app/modules/support/pgvector.sql').trimEnd(),
            ),
        )
        assert.match(sql, /--> statement-breakpoint\nCREATE TABLE "t_support_module" \(\);\n$/)
        assert.equal(
            read(root, `${MIGRATIONS}/${ai}/migration.sql`),
            'CREATE TABLE "t_ai_module" ();\n',
        )

        // Installed now: a second add stops.
        await assert.rejects(
            templateAdd({ root, names: ['ai'], kit: fakeKit(), ...quiet }),
            /ai is installed already/,
        )
    },
)

test(
    'the migration drift of the project stops the command before any change',
    PROJECT_TEST,
    async () => {
        const root = baseCopy()
        const before = treeOf(root)
        await assert.rejects(
            templateAdd({ root, names: ['ai'], kit: fakeKit({ drift: true }), ...quiet }),
            /changes no migration holds[\s\S]*t_drift/,
        )
        assert.deepEqual(treeOf(root), before)
    },
)

test('a failure half-way through the plan leaves the project as it was', PROJECT_TEST, async () => {
    const root = baseCopy()
    const before = treeOf(root)
    await assert.rejects(
        templateAdd({ root, names: ['ai', 'support'], kit: fakeKit(), faultAt: 60, ...quiet }),
        /Adding ai support failed and was undone: fault injected at step 60/,
    )
    assert.deepEqual(treeOf(root), before)
})

test(
    'postgres external: pgvector cases 1 and 2 stop before any change, case 3 writes',
    PROJECT_TEST,
    async () => {
        const external = (root) => {
            const record = JSON.parse(read(root, '.template.json'))
            writeJson(root, '.template.json', { ...record, postgres: 'external' })
        }
        for (const [found, message] of [
            [{ case: 1, where: 'db.example.com:5432' }, /has no pgvector extension/],
            [{ case: 2, role: 'app', database: 'acme' }, /role "app" may not install it/],
        ]) {
            const root = baseCopy(external)
            const before = treeOf(root)
            await assert.rejects(
                templateAdd({
                    root,
                    names: ['ai', 'support'],
                    kit: fakeKit(),
                    probe: async () => found,
                    ...quiet,
                }),
                message,
            )
            assert.deepEqual(treeOf(root), before, `case ${String(found.case)}: nothing changed`)
        }
        const root = baseCopy(external)
        const env = read(root, 'packages/backend/.env')
        let probed = 0
        const result = await templateAdd({
            root,
            names: ['ai', 'support'],
            kit: fakeKit(),
            probe: async () => {
                probed++
                return { case: 3, role: 'app', database: 'acme', installed: true }
            },
            ...quiet,
        })
        assert.equal(probed, 1)
        assert.equal(result.postgres, 'external')
        assert.deepEqual(JSON.parse(read(root, '.template.json')).modules, ['ai', 'support'])
        assert.equal(
            read(root, 'packages/backend/.env'),
            env,
            'external: .env (the image) untouched',
        )
        assert.match(
            read(root, 'packages/backend/.env.example'),
            /^POSTGRES_IMAGE=pgvector\/pgvector:1\.0\.0-pg16-trixie$/m,
        )

        // ai alone needs no pgvector: no probe.
        const plain = baseCopy(external)
        await templateAdd({
            root: plain,
            names: ['ai'],
            kit: fakeKit(),
            probe: async () => assert.fail('ai needs no pgvector'),
            ...quiet,
        })
        assert.match(read(plain, 'packages/backend/.env.example'), /^POSTGRES_IMAGE=postgres:16$/m)
    },
)

test(
    'without --from the template commit is fetched from template.repository',
    PROJECT_TEST,
    async () => {
        const root = baseCopy((copy) => {
            const record = JSON.parse(read(copy, '.template.json'))
            writeJson(copy, '.template.json', {
                ...record,
                template: { ...record.template, repository: ROOT },
            })
        })
        const result = await templateAdd({
            root,
            names: ['ai'],
            kit: fakeKit(),
            log: () => undefined,
        })
        assert.deepEqual(result.modules, ['ai'])
        assert.ok(existsSync(join(root, 'packages/backend/src/app/modules/ai')))
    },
)

test(
    'a template commit whose tree is not the recorded one is refused before any change',
    PROJECT_TEST,
    async () => {
        const root = baseCopy((copy) => {
            const record = JSON.parse(read(copy, '.template.json'))
            // What a full SHA of another revision gives: a commit whose tree is not the copy's.
            writeJson(copy, '.template.json', {
                ...record,
                template: { ...record.template, tree: 'f'.repeat(40) },
            })
        })
        const before = treeOf(root)
        // With --from and fetched from template.repository: the same check.
        for (const from of [ROOT, undefined]) {
            if (from === undefined) {
                const record = JSON.parse(read(root, '.template.json'))
                writeJson(root, '.template.json', {
                    ...record,
                    template: { ...record.template, repository: ROOT },
                })
            }
            await assert.rejects(
                templateAdd({ root, names: ['ai'], kit: fakeKit(), from, log: () => undefined }),
                /has the tree [0-9a-f]{40}, but \.template\.json records the tree f{40}[^]*nothing was changed/,
            )
        }
        const after = treeOf(root)
        delete after['.template.json']
        delete before['.template.json']
        assert.deepEqual(after, before)
    },
)

test('readRecord: a missing or incomplete .template.json', () => {
    const dir = mkdtempSync(join(tmpdir(), 'template-add-record-'))
    try {
        assert.throws(() => readRecord(dir), /\.template\.json is missing/)
        writeJson(dir, '.template.json', { template: {}, modules: 'ai', postgres: 'cloud' })
        assert.throws(
            () => readRecord(dir),
            /template\.repository[\s\S]*template\.commit[\s\S]*template\.tree[\s\S]*modules[\s\S]*postgres[\s\S]*project/,
        )
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

/** A `pg` client stand-in answering the pgvector questions. */
function fakeClient({ installed, available, create }) {
    const queries = []
    return {
        queries,
        query: async (text) => {
            queries.push(text.split(' ')[0])
            if (text.startsWith('SELECT')) {
                return { rows: [{ role: 'app', database: 'acme', installed, available }] }
            }
            if (text === 'CREATE EXTENSION vector' && create !== 'ok') throw create
            return { rows: [] }
        },
    }
}

test('pgvectorCase: the three cases, the installation tried and rolled back', async () => {
    const installed = fakeClient({ installed: true, available: true })
    assert.equal((await pgvectorCase(installed)).case, 3)
    assert.deepEqual(installed.queries, ['SELECT'])

    assert.equal((await pgvectorCase(fakeClient({ installed: false, available: false }))).case, 1)

    const refused = fakeClient({
        installed: false,
        available: true,
        create: Object.assign(new Error('permission denied'), { code: '42501' }),
    })
    assert.deepEqual(await pgvectorCase(refused), { case: 2, role: 'app', database: 'acme' })
    assert.deepEqual(refused.queries, ['SELECT', 'BEGIN', 'CREATE', 'ROLLBACK'])

    const allowed = fakeClient({ installed: false, available: true, create: 'ok' })
    assert.deepEqual(await pgvectorCase(allowed), {
        case: 3,
        role: 'app',
        database: 'acme',
        installed: false,
    })
    assert.deepEqual(allowed.queries, ['SELECT', 'BEGIN', 'CREATE', 'ROLLBACK'])

    const broken = fakeClient({ installed: false, available: true, create: new Error('boom') })
    await assert.rejects(pgvectorCase(broken), /boom/)
    assert.equal(broken.queries.at(-1), 'ROLLBACK')

    assert.match(pgvectorProblem({ case: 1 }, ['support']), /support needs pgvector/)
    assert.match(
        pgvectorProblem({ case: 2, role: 'r', database: 'd' }, ['support']),
        /CREATE EXTENSION vector in "d"/,
    )
    assert.equal(pgvectorProblem({ case: 3 }, ['support']), null)
})

test('addEnvVariables: the lines come back where they were, or at the end', () => {
    const source = '# A\nA=1\n\n# B and C\nB=2\nC=3\n\n# D\nD=4\n'
    const project = removeEnvVariables(source, ['B', 'C', 'D'])
    assert.equal(
        addEnvVariables(project, source, ['B', 'C'], ['D']),
        removeEnvVariables(source, ['D']),
    )
    assert.equal(
        addEnvVariables(project, source, ['D'], ['B', 'C']),
        removeEnvVariables(source, ['B', 'C']),
    )
    // A file changed by hand: the groups go at the end.
    const edited = `${project}X=9\n`
    assert.equal(
        addEnvVariables(edited, source, ['B', 'C'], ['D']),
        `${edited}\n# B and C\nB=2\nC=3\n`,
    )
    assert.equal(addEnvVariables(source, source, ['B'], []), source, 'already there')
    assert.deepEqual(envGroupsOf(source, ['C']), ['C=3'], 'a group shared with others: no comment')
})

test('the small parts', () => {
    const manifests = new Map([
        ['ai', { requires: [] }],
        ['support', { requires: ['ai'] }],
        ['x', { requires: ['support'] }],
    ])
    assert.deepEqual(orderByRequires(['x', 'support', 'ai'], manifests), ['ai', 'support', 'x'])
    assert.deepEqual(orderByRequires(['support'], manifests), ['support'])

    assert.equal(nextStamp('20261209235959'), '20261210000000')
    assert.equal(nextStamp('20261231235959'), '20270101000000')

    const compose = nextSteps({
        postgres: 'compose',
        image: 'pgvector/pgvector:1.0.0-pg16-trixie',
        packages: true,
    })
    assert.match(
        compose.join('\n'),
        /pnpm install[\s\S]*docker pull pgvector\/pgvector:1\.0\.0-pg16-trixie[\s\S]*services-up[\s\S]*db-migrate[\s\S]*db-seed/,
    )
    const external = nextSteps({ postgres: 'external', image: 'x', packages: false })
    assert.doesNotMatch(external.join('\n'), /services-up|docker pull|pnpm install/)
    assert.match(external.join('\n'), /db-migrate[\s\S]*db-seed[\s\S]*changed no image/)

    assert.deepEqual(parseArgs(['ai', 'support', '--from', '../tpl']), {
        names: ['ai', 'support'],
        from: '../tpl',
        root: undefined,
        help: false,
    })
    assert.throws(() => parseArgs(['--from']), /needs a value/)
    assert.throws(() => parseArgs(['--force']), /unknown option/)
})

test('databaseSettings reads PGSQL_PASSWORD as the backend does: raw, empty is none, blank refused', () => {
    const root = mkdtempSync(join(tmpdir(), 'template-add-db-'))
    try {
        const withPassword = (value) => databaseSettings(root, { PGSQL_PASSWORD: value }).password
        assert.equal(databaseSettings(root, {}).password, '')
        assert.equal(withPassword(''), '')
        assert.equal(withPassword(' secret '), ' secret ')
        for (const blank of [' ', '   ', '\t']) {
            assert.throws(() => withPassword(blank), { message: PGSQL_PASSWORD_BLANK_ERROR })
        }
        mkdirSync(join(root, 'packages/backend'), { recursive: true })
        writeFileSync(join(root, 'packages/backend/.env'), 'PGSQL_PASSWORD="   "\n')
        assert.throws(() => databaseSettings(root, {}), { message: PGSQL_PASSWORD_BLANK_ERROR })
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
    // The same words as the backend's startup check.
    const backend = readFileSync(join(ROOT, 'packages/backend/src/config/database.ts'), 'utf8')
    assert.ok(backend.includes(`'${PGSQL_PASSWORD_BLANK_ERROR}'`))
})
