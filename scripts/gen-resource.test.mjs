import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    chainProblems,
    conflicts,
    generate,
    migrationFolders,
    migrationProblems,
    namesOf,
    parseArgs,
    remove,
    sealState,
    singularOf,
    withoutComments,
} from './gen-resource.mjs'

// The generator against a copy of the files it reads and edits, taken from this tree, under a
// name no feature takes (the tree may hold a generated demo-items during an acceptance run): no
// drizzle-kit (the migration is checked by the acceptance run, see
// documentation/en/backend/gen-resource.md), no network.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EDITED = [
    'packages/backend/src/database/ids.ts',
    'packages/backend/src/database/schema.ts',
    'packages/backend/src/app/http/http-routes.ts',
]
/** The indexes of `shared`: a feature folder of shared/src/features/ needs no line in them. */
const SHARED_INDEXES = [
    'packages/shared/src/contracts/index.ts',
    'packages/shared/src/schemas/index.ts',
    'packages/shared/src/responses/index.ts',
    'packages/shared/src/index.ts',
    'packages/shared/package.json',
]

/**
 * A temporary root with the edited files, the `shared` sources the name check reads, and the
 * hand-written features and pages a `--remove` must never touch.
 */
function fixture() {
    const root = mkdtempSync(join(tmpdir(), 'gen-resource-test-'))
    for (const path of [
        ...EDITED,
        'packages/shared/src',
        'packages/shared/package.json',
        'packages/backend/src/app/features/notifications',
        'packages/backend/src/app/features/mfa',
        'documentation/backend',
        'documentation/en/backend',
    ]) {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        cpSync(join(ROOT, path), join(root, path), { recursive: true })
    }
    // Prettier finds the repository config from here.
    cpSync(join(ROOT, '.prettierrc.json'), join(root, '.prettierrc.json'))
    mkdirSync(join(root, 'packages/backend/src/drizzle/migrations'), { recursive: true })
    return root
}

const read = (root, path) => readFileSync(join(root, path), 'utf8')
const silent = () => undefined

const MIGRATIONS = 'packages/backend/src/drizzle/migrations'
const snapshotOf = (root, folder) => JSON.parse(read(root, `${MIGRATIONS}/${folder}/snapshot.json`))

/** A migration folder as drizzle-kit 1.0 writes it: its SQL and a snapshot chained to the last. */
function writeMigration(root, folder, sql, dir = join(root, MIGRATIONS)) {
    const last = readdirSync(dir).sort().at(-1)
    const prevIds =
        last === undefined
            ? []
            : [JSON.parse(readFileSync(join(dir, last, 'snapshot.json'), 'utf8')).id]
    mkdirSync(join(dir, folder), { recursive: true })
    writeFileSync(join(dir, folder, 'migration.sql'), sql)
    writeFileSync(
        join(dir, folder, 'snapshot.json'),
        JSON.stringify({ id: randomUUID(), prevIds }, null, 4),
    )
}

/** The SQL drizzle-kit writes for a generated table. */
const tableSql = (table) =>
    [
        `CREATE TABLE "${table}" (\n\t"id" bigserial PRIMARY KEY,\n\t"user_id" bigint NOT NULL,\n\t"title" varchar(200) NOT NULL\n);`,
        `CREATE INDEX "${table}_user_id_id_idx" ON "${table}" ("user_id","id" DESC NULLS LAST);`,
        `ALTER TABLE "${table}" ADD CONSTRAINT "${table}_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;`,
    ].join('\n--> statement-breakpoint\n')

/**
 * A stand-in for `drizzle-kit generate`: the drift run (no name) writes `drift` when given; the
 * run of a feature writes its table, plus `extra` (a change it would carry along).
 */
function fakeKit({ drift, extra } = {}) {
    let clock = 0
    return ({ out, name }) => {
        const folder = `2099010100${String(clock++).padStart(4, '0')}`
        if (name === undefined) {
            if (drift !== undefined) writeMigration(undefined, `${folder}_drift`, drift, out)
        } else {
            const table = name.replace(/^create_/, '')
            const sql =
                tableSql(table) +
                (extra === undefined ? '' : `\n--> statement-breakpoint\n${extra}`)
            writeMigration(undefined, `${folder}_${name}`, sql, out)
        }
        return { status: 0, stdout: '', stderr: '' }
    }
}

test('derives every name from the kebab plural', () => {
    const n = namesOf('demo-items')
    assert.equal(n.singular, 'demo-item')
    assert.equal(n.table, 'demo_items')
    assert.equal(n.tableConst, 'demoItems')
    assert.equal(n.idBrand, 'DemoItemId')
    assert.equal(n.idParam, 'demoItemId')
    assert.equal(n.contracts, 'demoItemContracts')
    assert.equal(n.routes, 'demoItemRoutes')
    assert.equal(n.migration, 'create_demo_items')
    assert.equal(namesOf('news', 'news-item').One, 'NewsItem')
})

test('takes the singular by the common English endings', () => {
    assert.equal(singularOf('notes'), 'note')
    assert.equal(singularOf('categories'), 'category')
    assert.equal(singularOf('addresses'), 'address')
    assert.equal(singularOf('boxes'), 'box')
    assert.equal(singularOf('saved-searches'), 'saved-search')
    assert.equal(singularOf('days'), 'day')
    assert.equal(singularOf('statuses'), 'status')
    assert.equal(singularOf('houses'), 'house')
    assert.equal(singularOf('causes'), 'cause')
})

test('refuses a name that is not kebab-case, too long, or with no plural', () => {
    for (const name of ['DemoItems', 'demo_items', 'demo--items', '-items', '1items', '']) {
        assert.throws(() => namesOf(name), /kebab-case/, name)
    }
    assert.throws(() => namesOf(`${'a'.repeat(40)}s`), /longer than 40/)
    assert.throws(() => namesOf('data'), /--singular/)
    assert.throws(() => namesOf('notes', 'Note'), /--singular "Note"/)
})

test('refuses a name whose identifiers the generated code already uses', () => {
    // `Result` is better-result's; `Error`, `Date`, `UserId` the same story.
    assert.throws(() => namesOf('results'), /already uses: Result\b/)
    assert.throws(() => namesOf('errors'), /Error/)
    assert.throws(() => namesOf('dates'), /Date/)
    assert.throws(() => namesOf('user-ids', 'user-id'), /UserId/)
    assert.doesNotThrow(() => namesOf('result-sets'))
})

test('drops the comments of a source and keeps its strings', () => {
    const source = [
        "const a = 'x//y' // NoteId",
        '/* NoteId */ const b = "/* kept */"',
        'const c = `u//v` /* multi',
        'line NoteId */ const d = 1',
        "const e = 'it\\'s // kept'",
    ].join('\n')
    assert.equal(
        withoutComments(source),
        [
            "const a = 'x//y' ",
            ' const b = "/* kept */"',
            'const c = `u//v`  const d = 1',
            "const e = 'it\\'s // kept'",
        ].join('\n'),
    )
})

test('parses the command line', () => {
    assert.deepEqual(parseArgs(['demo-items']), {
        remove: false,
        force: false,
        forceEdits: false,
        singular: undefined,
        name: 'demo-items',
    })
    const options = parseArgs(['--remove', 'news', '--singular', 'news-item', '--force'])
    assert.equal(options.remove, true)
    assert.equal(options.force, true)
    assert.equal(options.forceEdits, false)
    assert.equal(parseArgs(['--remove', 'news', '--force-edits']).forceEdits, true)
    assert.equal(options.singular, 'news-item')
    assert.throws(() => parseArgs(['--fields', 'x']), /unknown option --fields/)
    assert.throws(() => parseArgs(['a', 'b']), /one name only/)
    assert.throws(() => parseArgs(['news', '--singular']), /--singular needs a value/)
    assert.throws(() => parseArgs(['news', '--singular', '--force']), /--singular needs a value/)
})

test('refuses names that an existing feature holds', () => {
    const root = fixture()
    try {
        assert.deepEqual(conflicts(root, namesOf('probe-widgets')), [])
        // The tutorial's example: a name in a comment (ids.ts shows `NoteId`) takes nothing.
        assert.deepEqual(conflicts(root, namesOf('notes')), [])
        const taken = conflicts(root, namesOf('notifications'))
        assert.ok(taken.some((line) => line.includes('table notifications exists')))
        assert.ok(taken.some((line) => line.includes('the path /notifications is taken')))
        assert.ok(conflicts(root, namesOf('push-subscriptions')).length > 0)
        // A wire type of that name exists in shared/responses already.
        assert.ok(
            conflicts(root, namesOf('notification-items')).some((line) =>
                line.includes('NotificationItem is exported by shared already'),
            ),
        )
        // The contract of a feature folder of shared holds its paths as well.
        const other = 'packages/shared/src/features/probe-others'
        mkdirSync(join(root, other), { recursive: true })
        writeFileSync(
            join(root, other, 'contract.ts'),
            "export const probeOtherContracts = { list: contract()('get', '/probe-gadgets') }\n",
        )
        assert.ok(
            conflicts(root, namesOf('probe-gadgets')).some((line) =>
                line.includes(`the path /probe-gadgets is taken in ${other}/contract.ts`),
            ),
        )
        assert.ok(
            conflicts(root, namesOf('probe-others')).some((line) =>
                line.includes(`${other} exists`),
            ),
        )
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('writes a feature, refuses to write it twice, and removes it to the byte', async () => {
    const root = fixture()
    try {
        const before = Object.fromEntries(
            [...EDITED, ...SHARED_INDEXES].map((path) => [path, read(root, path)]),
        )
        const hadFeatures = existsSync(join(root, 'packages/shared/src/features'))
        const { written, edited } = await generate({
            root,
            name: 'probe-widgets',
            migration: false,
            log: silent,
        })

        const feature = 'packages/backend/src/app/features/probe-widgets'
        assert.deepEqual(
            written.filter((path) => path.startsWith(feature)).sort(),
            [
                'probe-widget-controller.ts',
                'probe-widget-repository.pg.test.ts',
                'probe-widget-repository.ts',
                'probe-widget-service.spec.ts',
                'probe-widget-service.ts',
                'probe-widget-transformer.spec.ts',
                'probe-widget-transformer.ts',
                'index.ts',
                'routes.ts',
                'routes.spec.ts',
            ]
                .map((file) => `${feature}/${file}`)
                .sort(),
        )
        const shared = 'packages/shared/src/features/probe-widgets'
        assert.deepEqual(written.filter((path) => path.startsWith('packages/shared/')).sort(), [
            `${shared}/contract.ts`,
            `${shared}/schemas.ts`,
        ])
        assert.equal(written.length, 14)
        assert.deepEqual(edited, EDITED)
        // No index of shared changes: the feature folder is imported by its path.
        for (const path of SHARED_INDEXES) assert.equal(read(root, path), before[path], path)
        for (const path of written) assert.ok(existsSync(join(root, path)), path)

        // The executor type comes from the database helpers, not from the repositories.
        assert.match(
            read(root, `${feature}/probe-widget-repository.ts`),
            /^import type \{ DbExecutor \} from '#database\/transaction\.js'$/m,
        )

        // Registered once in each file it is registered in.
        const schema = read(root, 'packages/backend/src/database/schema.ts')
        assert.match(schema, /^ {4}ProbeWidgetId,$/m)
        assert.match(schema, /export const probeWidgets = pgTable\(\n {4}'probe_widgets',/)
        assert.match(
            read(root, 'packages/backend/src/database/ids.ts'),
            /export const ProbeWidgetId = defineRowId\('ProbeWidgetId'\)\nexport type ProbeWidgetId = RowIdOf<typeof ProbeWidgetId>/,
        )
        const http = read(root, 'packages/backend/src/app/http/http-routes.ts')
        assert.match(
            http,
            /^import \{ probeWidgetRoutes \} from '#app\/features\/probe-widgets\/routes\.js'$/m,
        )
        assert.match(http, / {4}probeWidgetRoutes,\n\] satisfies HttpRouteList/)

        // Five owner-scoped routes, every one in an authenticated group.
        const routes = read(root, `${feature}/routes.ts`)
        assert.equal(routes.match(/defineAuthenticatedRoute\(\{/g)?.length, 5)
        assert.match(routes, /authenticatedGroup\(\{/)
        assert.match(routes, /middlewares: \['session_web', 'csrf_guard'\]/)
        // Prettier wraps by the length of the names: compared with the whitespace collapsed.
        const contractSource = read(root, `${shared}/contract.ts`)
        // The browser imports the contract: its only value import is the contract helper.
        assert.deepEqual(
            [...contractSource.matchAll(/^import (type )?[\s\S]*? from '([^']+)'$/gm)].map(
                (m) => `${m[1] ?? ''}${m[2]}`,
            ),
            ['../../contracts/core.js', 'type ./schemas.js'],
        )
        assert.match(
            routes,
            /from 'shared\/features\/probe-widgets\/contract'[\s\S]*from 'shared\/features\/probe-widgets\/schemas'/,
        )
        const contract = contractSource.replace(/\s+/g, ' ').replace(/\( /g, '(')
        for (const route of [
            "('get', '/probe-widgets'",
            "('post', '/probe-widgets'",
            "('get', '/probe-widgets/:probeWidgetId'",
            "('patch', '/probe-widgets/:probeWidgetId'",
            "('delete', '/probe-widgets/:probeWidgetId'",
        ]) {
            assert.ok(contract.includes(route), route)
        }

        // Both locales, each with its sidebar place.
        for (const page of ['documentation/backend', 'documentation/en/backend']) {
            const text = read(root, `${page}/probe-widgets.md`)
            assert.match(
                text,
                /^---\nsidebar:\n {4}group: backend\n {4}order: 1000\n---\n\n<!-- Generated by pnpm gen:resource probe-widgets \(sha256:[0-9a-f]{16}\) -->\n\n# Probe widgets\n/,
            )
        }

        await assert.rejects(
            generate({ root, name: 'probe-widgets', migration: false, log: silent }),
            /Cannot generate probe-widgets:[\s\S]*packages\/backend\/src\/app\/features\/probe-widgets exists/,
        )

        // Every written file carries the marker --remove looks for, with the hash of its content.
        for (const path of written) {
            assert.match(read(root, path), /Generated by pnpm gen:resource probe-widgets\b/, path)
            assert.equal(sealState(read(root, path)), 'sealed', path)
        }
        assert.match(
            schema,
            /^\/\/ Generated by pnpm gen:resource probe-widgets \(sha256:[0-9a-f]{16}\)\.$/m,
        )
        assert.doesNotMatch(schema, /sha256:0{16}/)

        remove({ root, name: 'probe-widgets', log: silent })
        for (const path of written) assert.equal(existsSync(join(root, path)), false, path)
        assert.equal(existsSync(join(root, shared)), false, shared)
        // shared/src/features/ is as before: gone when this feature made it (no empty folder
        // left), kept when the tree has other feature folders (a generated demo-items).
        assert.equal(existsSync(join(root, 'packages/shared/src/features')), hadFeatures)
        assert.ok(existsSync(join(root, 'packages/backend/src/app/features/notifications')))
        for (const path of [...EDITED, ...SHARED_INDEXES]) {
            assert.equal(read(root, path), before[path], path)
        }
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('removes the migration folder of the feature, and leaves the others', async () => {
    const root = fixture()
    try {
        const kit = fakeKit()
        writeMigration(root, '20200101000000_other', 'CREATE TABLE "others" ();\n')
        await generate({ root, name: 'probe-widgets', drizzleKit: kit, log: silent })
        const [own] = readdirSync(join(root, MIGRATIONS)).filter((f) =>
            f.endsWith('_probe_widgets'),
        )
        assert.ok(own, 'the migration was written')
        assert.deepEqual(snapshotOf(root, own).prevIds, [
            snapshotOf(root, '20200101000000_other').id,
        ])
        const { removed } = remove({ root, name: 'probe-widgets', log: silent })
        assert.ok(removed.includes(`${MIGRATIONS}/${own}`))
        assert.deepEqual(readdirSync(join(root, MIGRATIONS)), ['20200101000000_other'])
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('takes back what it wrote when a registration point is missing', async () => {
    const root = fixture()
    try {
        const http = 'packages/backend/src/app/http/http-routes.ts'
        const without = read(root, http).replace('] satisfies HttpRouteList', ']')
        writeFileSync(join(root, http), without)
        const ids = read(root, 'packages/backend/src/database/ids.ts')
        const hadFeatures = existsSync(join(root, 'packages/shared/src/features'))

        await assert.rejects(
            generate({ root, name: 'probe-widgets', migration: false, log: silent }),
            /cannot find where to add the routes/,
        )
        assert.equal(
            existsSync(join(root, 'packages/backend/src/app/features/probe-widgets')),
            false,
        )
        assert.equal(existsSync(join(root, 'packages/shared/src/features')), hadFeatures)
        assert.equal(existsSync(join(root, 'packages/shared/src/features/probe-widgets')), false)
        assert.equal(read(root, 'packages/backend/src/database/ids.ts'), ids)
        assert.equal(read(root, http), without)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

/** Every file under `dir` with its text, to show that a refused --remove changed nothing. */
const snapshot = (root, dirs) => {
    const files = {}
    const walk = (rel) => {
        const abs = join(root, rel)
        if (!existsSync(abs)) return
        if (!statSync(abs).isDirectory()) {
            files[rel] = readFileSync(abs, 'utf8')
            return
        }
        for (const entry of readdirSync(abs)) walk(`${rel}/${entry}`)
    }
    for (const dir of dirs) walk(dir)
    return files
}

test('never removes a feature it did not write, whatever --singular says', () => {
    const root = fixture()
    try {
        const watched = ['packages', 'documentation']
        const before = snapshot(root, watched)
        for (const [name, singular] of [
            ['notifications', undefined],
            ['mfa', 'mf'],
            ['websocket', 'ws'],
            ['account', 'accoun'],
        ]) {
            assert.throws(
                () => remove({ root, name, singular, force: true, log: silent }),
                /Refusing to remove/,
                name,
            )
        }
        assert.deepEqual(snapshot(root, watched), before)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('refuses a generated feature with a file added or changed by hand', async () => {
    const root = fixture()
    try {
        await generate({ root, name: 'probe-widgets', migration: false, log: silent })
        const feature = 'packages/backend/src/app/features/probe-widgets'
        writeFileSync(join(root, feature, 'probe-widget-policy.ts'), 'export const x = 1\n')
        assert.throws(
            () => remove({ root, name: 'probe-widgets', log: silent }),
            /probe-widget-policy\.ts was added by hand/,
        )
        rmSync(join(root, feature, 'probe-widget-policy.ts'))
        const shared = 'packages/shared/src/features/probe-widgets'
        writeFileSync(join(root, shared, 'guards.ts'), 'export const y = 1\n')
        assert.throws(
            () => remove({ root, name: 'probe-widgets', log: silent }),
            /probe-widgets\/guards\.ts was added by hand/,
        )
        rmSync(join(root, shared, 'guards.ts'))
        const routes = join(root, feature, 'routes.ts')
        writeFileSync(
            routes,
            readFileSync(routes, 'utf8').replace(/^\/\/ Generated by[^\n]*\n/, ''),
        )
        assert.throws(
            () => remove({ root, name: 'probe-widgets', log: silent }),
            /routes\.ts was not written by pnpm gen:resource probe-widgets/,
        )
        assert.ok(existsSync(join(root, feature, 'index.ts')))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('refuses a generated feature that is on a shared branch, unless --force', async () => {
    const root = fixture()
    const run = (...args) =>
        spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
            cwd: root,
            stdio: 'ignore',
        })
    try {
        await generate({ root, name: 'probe-widgets', migration: false, log: silent })
        assert.equal(run('init', '-q', '-b', 'dev').status, 0)
        run('add', '-A')
        assert.equal(run('commit', '-q', '-m', 'merged').status, 0)

        const warnings = []
        assert.throws(
            () => remove({ root, name: 'probe-widgets', log: (line) => warnings.push(line) }),
            /it is merged[\s\S]*probe-widgets\/routes\.ts \(dev\)/,
        )
        // No origin/* here: the check may be stale, and says so.
        assert.ok(warnings.some((line) => /git fetch/.test(line)))
        assert.ok(existsSync(join(root, 'packages/backend/src/app/features/probe-widgets')))

        remove({ root, name: 'probe-widgets', force: true, log: silent })
        assert.equal(
            existsSync(join(root, 'packages/backend/src/app/features/probe-widgets')),
            false,
        )
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('removes shared/src/features/ when the removed feature leaves it empty, not otherwise', async () => {
    for (const other of [false, true]) {
        const root = fixture()
        try {
            const features = join(root, 'packages/shared/src/features')
            rmSync(features, { recursive: true, force: true })
            if (other) {
                mkdirSync(join(features, 'kept'), { recursive: true })
                writeFileSync(join(features, 'kept', 'contract.ts'), 'export {}\n')
            }
            await generate({ root, name: 'probe-widgets', migration: false, log: silent })
            remove({ root, name: 'probe-widgets', log: silent })
            assert.equal(existsSync(features), other, `other feature: ${String(other)}`)
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    }
})

const WATCHED = ['packages', 'documentation']

test('refuses a derived name that repeats another: demo-1items --singular demo1items', () => {
    assert.throws(() => namesOf('demo-1items', 'demo1items'), /give the same identifier Demo1items/)
    assert.doesNotThrow(() => namesOf('demo-items'))
})

test('refuses names an index or constraint of a migration already holds', () => {
    const root = fixture()
    try {
        writeMigration(
            root,
            '20200101000000_old',
            'CREATE INDEX "probe_widgets_user_id_id_idx" ON "old" ("id");\n',
        )
        assert.ok(
            conflicts(root, namesOf('probe-widgets')).some((line) =>
                line.includes('probe_widgets_user_id_id_idx is a name in'),
            ),
        )
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('--remove refuses a generated file edited by hand, and changes nothing', async () => {
    const root = fixture()
    try {
        await generate({ root, name: 'probe-widgets', drizzleKit: fakeKit(), log: silent })
        const service = 'packages/backend/src/app/features/probe-widgets/probe-widget-service.ts'
        writeFileSync(join(root, service), `${read(root, service)}// my rule\n`)
        const before = snapshot(root, WATCHED)
        assert.throws(
            () => remove({ root, name: 'probe-widgets', log: silent }),
            /nothing was changed[\s\S]*probe-widget-service\.ts was changed by hand[\s\S]*--force-edits/,
        )
        assert.deepEqual(snapshot(root, WATCHED), before)

        // A page as well: its marker is an HTML comment.
        const page = 'documentation/en/backend/probe-widgets.md'
        writeFileSync(join(root, page), `${read(root, page)}\nMy notes.\n`)
        assert.throws(
            () => remove({ root, name: 'probe-widgets', log: silent }),
            /probe-widgets\.md was changed by hand/,
        )

        // --force-edits: the developer says the edits may go.
        remove({ root, name: 'probe-widgets', forceEdits: true, log: silent })
        assert.equal(existsSync(join(root, service)), false)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('--remove refuses a table changed by hand, unless --force-edits', async () => {
    const root = fixture()
    try {
        const schemaPath = 'packages/backend/src/database/schema.ts'
        const original = read(root, schemaPath)
        await generate({ root, name: 'probe-widgets', migration: false, log: silent })
        const generated = read(root, schemaPath)
        const at = generated.indexOf('export const probeWidgets = pgTable(')
        assert.ok(at > 0)
        writeFileSync(
            join(root, schemaPath),
            // The block of this feature: the tree may hold a generated demo-items above it.
            generated.slice(0, at) +
                generated
                    .slice(at)
                    .replace(
                        "        body: text('body'),\n",
                        "        body: text('body'),\n        done: boolean('done'),\n",
                    ),
        )
        assert.notEqual(read(root, schemaPath), generated)
        const before = snapshot(root, WATCHED)
        assert.throws(
            () => remove({ root, name: 'probe-widgets', log: silent }),
            /the table probeWidgets in [^\n]*schema\.ts was changed by hand/,
        )
        assert.deepEqual(snapshot(root, WATCHED), before)
        remove({ root, name: 'probe-widgets', forceEdits: true, log: silent })
        assert.equal(read(root, schemaPath), original)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('--remove refuses a migration edited by hand, unless --force-edits', async () => {
    const root = fixture()
    try {
        await generate({ root, name: 'probe-widgets', drizzleKit: fakeKit(), log: silent })
        const [own] = migrationFolders(root, namesOf('probe-widgets'))
        const folder = `${MIGRATIONS}/${own}`
        const sqlPath = `${folder}/migration.sql`
        const sql = read(root, sqlPath)
        // The marker is a SQL comment on the first line: the hash of migration.sql, then of
        // snapshot.json.
        assert.match(
            sql,
            /^-- Generated by pnpm gen:resource probe-widgets \(sha256:[0-9a-f]{16}; snapshot\.json sha256:[0-9a-f]{16}\)\.\nCREATE TABLE "probe_widgets"/,
        )
        assert.equal(sealState(sql), 'sealed')
        assert.deepEqual(migrationProblems(sql, namesOf('probe-widgets')), [])
        const refuses = (pattern) => {
            const before = snapshot(root, WATCHED)
            assert.throws(
                () => remove({ root, name: 'probe-widgets', log: silent }),
                new RegExp(`nothing was changed[\\s\\S]*${pattern.source}`),
            )
            assert.deepEqual(snapshot(root, WATCHED), before)
        }
        const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

        // The reviewer's case: the length of title changed in the SQL, still only the table.
        writeFileSync(join(root, sqlPath), sql.replace('varchar(200)', 'varchar(500)'))
        assert.deepEqual(migrationProblems(read(root, sqlPath), namesOf('probe-widgets')), [])
        refuses(new RegExp(`${escaped(sqlPath)} was changed by hand[^\\n]*--force-edits`))
        writeFileSync(join(root, sqlPath), sql)

        // The snapshot drizzle-kit wrote next to it.
        const snapshotPath = `${folder}/snapshot.json`
        const snap = read(root, snapshotPath)
        writeFileSync(join(root, snapshotPath), snap.replace('"prevIds"', '"prevIds" ').trimEnd())
        refuses(new RegExp(`${escaped(snapshotPath)} was changed by hand`))
        rmSync(join(root, snapshotPath))
        refuses(new RegExp(`${escaped(snapshotPath)} was deleted by hand`))
        writeFileSync(join(root, snapshotPath), snap)

        // A file added to the folder, and a marker taken out.
        writeFileSync(join(root, folder, 'notes.txt'), 'mine\n')
        refuses(new RegExp(`${escaped(folder)}/notes\\.txt was added by hand`))
        rmSync(join(root, folder, 'notes.txt'))
        writeFileSync(join(root, sqlPath), sql.slice(sql.indexOf('\n') + 1))
        refuses(new RegExp(`${escaped(sqlPath)} has no content hash`))

        // --force-edits: the developer says the edits may go.
        writeFileSync(join(root, sqlPath), sql.replace('varchar(200)', 'varchar(500)'))
        writeFileSync(join(root, snapshotPath), `${snap}\n`)
        remove({ root, name: 'probe-widgets', forceEdits: true, log: silent })
        assert.deepEqual(readdirSync(join(root, MIGRATIONS)), [])
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('--remove refuses a registration changed by hand before it deletes anything', async () => {
    for (const [path, from, to] of [
        [
            'packages/backend/src/app/http/http-routes.ts',
            '    probeWidgetRoutes,\n',
            '    probeWidgetRoutes, // mine\n',
        ],
        [
            'packages/backend/src/database/ids.ts',
            "export const ProbeWidgetId = defineRowId('ProbeWidgetId')\n",
            "export const ProbeWidgetId = defineRowId('ProbeWidgetId') // mine\n",
        ],
        [
            'packages/backend/src/database/schema.ts',
            '    ProbeWidgetId,\n',
            '    ProbeWidgetId, // mine\n',
        ],
    ]) {
        const root = fixture()
        try {
            await generate({ root, name: 'probe-widgets', migration: false, log: silent })
            const text = read(root, path)
            assert.ok(text.includes(from), path)
            writeFileSync(join(root, path), text.replace(from, to))
            const before = snapshot(root, WATCHED)
            assert.throws(
                () => remove({ root, name: 'probe-widgets', forceEdits: true, log: silent }),
                new RegExp(
                    `nothing was changed[\\s\\S]*${path.replaceAll('.', '\\.')} still names probe-widgets`,
                ),
                path,
            )
            // Byte-identical: no file deleted, no registration edited.
            assert.deepEqual(snapshot(root, WATCHED), before, path)
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    }
})

test('--remove puts back every step taken when applying fails half-way', async () => {
    const root = fixture()
    try {
        await generate({ root, name: 'probe-widgets', drizzleKit: fakeKit(), log: silent })
        const before = snapshot(root, WATCHED)
        // 3 registration files, then 5 deletions (two folders, two pages, the migration), then
        // the empty folders: a fault before each step.
        for (let step = 0; step <= 8; step++) {
            assert.throws(
                () => remove({ root, name: 'probe-widgets', faultAt: step, log: silent }),
                /failed and was undone: fault injected/,
                `step ${String(step)}`,
            )
            assert.deepEqual(snapshot(root, WATCHED), before, `step ${String(step)}`)
        }
        remove({ root, name: 'probe-widgets', log: silent })
        assert.deepEqual(readdirSync(join(root, MIGRATIONS)), [])
        assert.equal(
            existsSync(join(root, 'packages/backend/src/app/features/probe-widgets')),
            false,
        )
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('refuses to generate while the schema has a change without a migration', async () => {
    const root = fixture()
    try {
        const before = snapshot(root, WATCHED)
        await assert.rejects(
            generate({
                root,
                name: 'probe-widgets',
                drizzleKit: fakeKit({ drift: 'CREATE TABLE "stray_things" ();\n' }),
                log: silent,
            }),
            /schema\.ts has changes no migration holds[\s\S]*make db-generate[\s\S]*stray_things/,
        )
        assert.deepEqual(snapshot(root, WATCHED), before)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('takes everything back when the migration holds more than the table of the feature', async () => {
    const root = fixture()
    try {
        const before = snapshot(root, WATCHED)
        await assert.rejects(
            generate({
                root,
                name: 'probe-widgets',
                drizzleKit: fakeKit({ extra: 'CREATE TABLE "stray_things" ();' }),
                log: silent,
            }),
            /holds more than the table probe_widgets[\s\S]*CREATE TABLE "stray_things"/,
        )
        assert.deepEqual(snapshot(root, WATCHED), before)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('accepts only the table, index and foreign key of the feature in its migration', () => {
    const n = namesOf('demo-items')
    assert.deepEqual(migrationProblems(tableSql('demo_items'), n), [])
    assert.ok(migrationProblems(`${tableSql('demo_items')};DROP TABLE "users";`, n).length > 0)
    const other = migrationProblems(
        `${tableSql('demo_items')}\n--> statement-breakpoint\nALTER TABLE "users" ADD COLUMN "x" text;`,
        n,
    )
    assert.match(other.join('\n'), /not of demo_items: ALTER TABLE "users"/)
    assert.match(
        migrationProblems(tableSql('other_items'), n).join('\n'),
        /no CREATE TABLE "demo_items"/,
    )
})

test('removes only the newest migration: two features, then the first refuses', async () => {
    const root = fixture()
    try {
        const kit = fakeKit()
        await generate({ root, name: 'probe-widgets', drizzleKit: kit, log: silent })
        await generate({ root, name: 'probe-gizmos', drizzleKit: kit, log: silent })
        const [first, second] = readdirSync(join(root, MIGRATIONS)).sort()
        assert.ok(
            first.endsWith('_create_probe_widgets') && second.endsWith('_create_probe_gizmos'),
        )
        assert.deepEqual(snapshotOf(root, second).prevIds, [snapshotOf(root, first).id])
        assert.match(chainProblems(root, first).join('\n'), /builds on it \(snapshot prevIds\)/)

        const before = snapshot(root, WATCHED)
        assert.throws(
            () =>
                remove({ root, name: 'probe-widgets', force: true, forceEdits: true, log: silent }),
            /nothing was changed[\s\S]*the migration [^\n]*_create_probe_gizmos comes after/,
        )
        assert.deepEqual(snapshot(root, WATCHED), before)

        // Newest first: both go, and the chain that is left is whole.
        remove({ root, name: 'probe-gizmos', log: silent })
        assert.deepEqual(readdirSync(join(root, MIGRATIONS)), [first])
        assert.deepEqual(chainProblems(root, first), [])
        remove({ root, name: 'probe-widgets', log: silent })
        assert.deepEqual(readdirSync(join(root, MIGRATIONS)), [])
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('takes only its own migration folder: create-items is not items', () => {
    const root = fixture()
    try {
        writeMigration(root, '20200101000000_create_create_items', tableSql('create_items'))
        mkdirSync(join(root, MIGRATIONS, 'meta'))
        assert.deepEqual(migrationFolders(root, namesOf('items')), [])
        assert.deepEqual(migrationFolders(root, namesOf('create-items')), [
            '20200101000000_create_create_items',
        ])
        assert.ok(!conflicts(root, namesOf('items')).some((line) => line.includes('a migration')))
        // A folder that is not a timestamped migration is not part of the chain.
        assert.deepEqual(chainProblems(root, '20200101000000_create_create_items'), [])
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('--remove refuses while code or pages outside the feature use it', async () => {
    const uses = [
        [
            'packages/backend/src/app/features/notifications/uses-widgets.ts',
            "import { probeWidgetService } from '#app/features/probe-widgets/index.js'\nexport const x = probeWidgetService\n",
            /uses-widgets\.ts imports features\/probe-widgets\//,
        ],
        [
            'packages/frontend/src/views/WidgetsPage.ts',
            "import { probeWidgetContracts } from 'shared/features/probe-widgets/contract'\nexport const c = probeWidgetContracts\n",
            /WidgetsPage\.ts imports features\/probe-widgets\//,
        ],
        [
            'packages/backend/src/database/relations.ts',
            "import * as schema from './schema.js'\nexport const relations = defineRelations(schema, (r) => ({\n    probeWidgets: { user: r.one.users({ from: r.probeWidgets.userId, to: r.users.id }) },\n}))\n",
            /relations\.ts uses probeWidgets/,
        ],
        [
            'packages/backend/src/app/features/notifications/widget-id.ts',
            "import type { ProbeWidgetId } from '#app/shared/domain/ids.js'\nexport type W = ProbeWidgetId\n",
            /widget-id\.ts uses ProbeWidgetId/,
        ],
        [
            'documentation/en/backend/notifications-extra.md',
            '# Extra\n\nSee [widgets](/en/backend/probe-widgets).\n',
            /notifications-extra\.md links to the page of probe-widgets/,
        ],
    ]
    for (const [path, text, message] of uses) {
        const root = fixture()
        try {
            await generate({ root, name: 'probe-widgets', migration: false, log: silent })
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), text)
            const before = snapshot(root, WATCHED)
            assert.throws(
                () =>
                    remove({
                        root,
                        name: 'probe-widgets',
                        force: true,
                        forceEdits: true,
                        log: silent,
                    }),
                (error) => /nothing was changed/.test(error.message) && message.test(error.message),
                path,
            )
            assert.deepEqual(snapshot(root, WATCHED), before, path)
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    }
})

test('a local name like the table is not a use, and OS junk in a folder is not a hand file', async () => {
    const root = fixture()
    try {
        await generate({ root, name: 'probe-widgets', migration: false, log: silent })
        // The same word declared locally, with the schema imported for something else.
        writeFileSync(
            join(root, 'packages/backend/src/app/features/notifications/local-word.ts'),
            "import { users } from '#database/schema.js'\nconst probeWidgets = [users]\nexport default probeWidgets\n",
        )
        writeFileSync(join(root, 'packages/backend/src/app/features/probe-widgets/.DS_Store'), 'x')
        remove({ root, name: 'probe-widgets', log: silent })
        assert.equal(
            existsSync(join(root, 'packages/backend/src/app/features/probe-widgets')),
            false,
        )
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('guards every change and delete with the revision the client read', async () => {
    const root = fixture()
    try {
        await generate({ root, name: 'probe-widgets', migration: false, log: silent })
        const feature = 'packages/backend/src/app/features/probe-widgets'
        const shared = 'packages/shared/src/features/probe-widgets'

        // The table counts the changes of a row.
        assert.match(
            read(root, 'packages/backend/src/database/schema.ts'),
            /^ {8}revision: integer\('revision'\)\.notNull\(\)\.default\(1\),$/m,
        )
        // UPDATE and DELETE name the revision next to the id and the owner; UPDATE moves it on in
        // the same statement, back to 1 at the int4 maximum instead of failing with 22003.
        const repository = withoutComments(read(root, `${feature}/probe-widget-repository.ts`))
        const guarded =
            /eq\(probeWidgets\.id, id\),\s*eq\(probeWidgets\.userId, userId\),\s*eq\(probeWidgets\.revision, revision\),?\s*\)/g
        assert.equal(repository.match(guarded)?.length, 2)
        assert.match(
            repository,
            /\.update\(probeWidgets\)\s*\.set\(\{\s*\.\.\.data,\s*revision: sql`CASE WHEN \$\{probeWidgets\.revision\} >= \$\{INT4_MAX\} THEN 1 ELSE \$\{probeWidgets\.revision\} \+ 1 END`,\s*\}\)/,
        )
        assert.match(repository, /^const INT4_MAX = 2147483647$/m)
        assert.match(
            read(root, `${feature}/probe-widget-repository.pg.test.ts`),
            /it\('wraps the revision to 1 past the int4 maximum instead of failing, and deletes there'/,
        )
        assert.match(repository, /\.delete\(probeWidgets\)\s*\.where\(\s*and\(/)

        // The contracts carry it: in every row, required in PATCH, in the query of DELETE.
        const schemas = read(root, `${shared}/schemas.ts`)
        // Bounded by the int4 column: a larger number is a 422, never a database error (22003).
        const INT4 = String.raw`'1 <= number\.integer <= 2147483647'`
        assert.match(
            schemas,
            new RegExp(String.raw`UpdateProbeWidgetInputSchema = type\(\{\n {4}revision: ${INT4},`),
        )
        assert.match(
            schemas,
            new RegExp(String.raw`ProbeWidgetSchema = type\(\{[^}]*\n {4}revision: ${INT4},`),
        )
        assert.match(
            schemas,
            new RegExp(
                String.raw`RemoveProbeWidgetQuerySchema = type\(\{\n {4}revision: type\('string\.integer\.parse'\)\.pipe\(type\(${INT4}\)\),`,
            ),
        )
        assert.doesNotMatch(schemas, /revision: 'number\.integer >= 1'|PositiveIntFromString/)
        const routesSpec = read(root, `${feature}/routes.spec.ts`)
        assert.match(routesSpec, /refuses one past it with 422/)
        assert.match(
            routesSpec,
            /for \(const revision of \['2147483648', '99999999999', '0', 'x'\]\)/,
        )
        assert.match(
            routesSpec,
            /const VALIDATION_FAILED = \{ code: 'validation_failed', statusCode: 422 \}/,
        )
        assert.match(
            read(root, `${shared}/contract.ts`),
            /remove: contract<\s*undefined,\s*RemoveProbeWidgetQueryInput,\s*DeleteProbeWidgetResponse,?\s*>/,
        )
        assert.match(
            read(root, `${feature}/routes.ts`),
            /schemas: \{\s*query: RemoveProbeWidgetQuerySchema,\s*response: DeleteProbeWidgetResponseSchema,?\s*\}/,
        )
        assert.match(
            read(root, `${feature}/probe-widget-controller.ts`),
            /probeWidgetService\.remove\(\s*userId,\s*id,\s*context\.httpData\.query\.revision,?\s*\)/,
        )

        // A write that matched nothing is told apart by an owner-scoped read: 409 or 404.
        const service = read(root, `${feature}/probe-widget-service.ts`)
        assert.match(
            service,
            /conflict\(\s*'Probe widget was changed after it was read',\s*'stale_revision',?\s*\)/,
        )
        assert.match(
            service,
            /const row = await probeWidgetRepository\.findForUser\(userId, id\)\n {4}return row === undefined \? probeWidgetNotFound\(\) : probeWidgetStale\(\)/,
        )
        assert.equal(service.match(/await missingOrStale\(userId, id\)/g)?.length, 2)

        // The generated tests cover the race, the stale delete and the foreign row.
        const pg = read(root, `${feature}/probe-widget-repository.pg.test.ts`)
        assert.match(pg, /lets exactly one of two concurrent changes from the same read win/)
        assert.match(pg, /waitForLockWaiters\(\(query\) => pool\.query\(query\), 1\)/)
        assert.match(pg, /refuses a change or a delete from an older read with 409/)
        assert.match(pg, /answers 404, not 409, for a row of another user/)
        assert.match(read(root, `${feature}/probe-widget-service.spec.ts`), /stale_revision/)
        for (const page of [
            'documentation/backend/probe-widgets.md',
            'documentation/en/backend/probe-widgets.md',
        ]) {
            assert.match(read(root, page), /`revision`[\s\S]*"stale_revision"/, page)
        }
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('generates a resource named like a Playwright type (routes: Route)', async () => {
    // `pages` stays refused for its own reason: `page` is a local name of the generated service.
    assert.throws(() => namesOf('pages'), /already uses: page;/)
    const root = fixture()
    try {
        const { written } = await generate({ root, name: 'routes', migration: false, log: silent })
        assert.ok(written.includes('packages/shared/src/features/routes/schemas.ts'))
        assert.match(
            read(root, 'packages/shared/src/features/routes/schemas.ts'),
            /export const RouteSchema = type\(/,
        )
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
