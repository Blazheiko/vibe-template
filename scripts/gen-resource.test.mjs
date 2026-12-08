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
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    conflicts,
    generate,
    namesOf,
    parseArgs,
    remove,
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
    'packages/backend/src/app/routes/http-routes.ts',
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
        singular: undefined,
        name: 'demo-items',
    })
    const options = parseArgs(['--remove', 'news', '--singular', 'news-item', '--force'])
    assert.equal(options.remove, true)
    assert.equal(options.force, true)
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
            ]
                .map((file) => `${feature}/${file}`)
                .sort(),
        )
        const shared = 'packages/shared/src/features/probe-widgets'
        assert.deepEqual(written.filter((path) => path.startsWith('packages/shared/')).sort(), [
            `${shared}/contract.ts`,
            `${shared}/schemas.ts`,
        ])
        assert.equal(written.length, 13)
        assert.deepEqual(edited, EDITED)
        // No index of shared changes: the feature folder is imported by its path.
        for (const path of SHARED_INDEXES) assert.equal(read(root, path), before[path], path)
        for (const path of written) assert.ok(existsSync(join(root, path)), path)

        // Registered once in each file it is registered in.
        const schema = read(root, 'packages/backend/src/database/schema.ts')
        assert.match(schema, /^ {4}ProbeWidgetId,$/m)
        assert.match(schema, /export const probeWidgets = pgTable\(\n {4}'probe_widgets',/)
        assert.match(
            read(root, 'packages/backend/src/database/ids.ts'),
            /export const ProbeWidgetId = defineRowId\('ProbeWidgetId'\)\nexport type ProbeWidgetId = RowIdOf<typeof ProbeWidgetId>/,
        )
        const http = read(root, 'packages/backend/src/app/routes/http-routes.ts')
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
                /^---\nsidebar:\n {4}group: backend\n {4}order: 1000\n---\n\n<!-- Generated by pnpm gen:resource probe-widgets -->\n\n# Probe widgets\n/,
            )
        }

        await assert.rejects(
            generate({ root, name: 'probe-widgets', migration: false, log: silent }),
            /Cannot generate probe-widgets:[\s\S]*packages\/backend\/src\/app\/features\/probe-widgets exists/,
        )

        // Every written file carries the marker --remove looks for.
        for (const path of written) {
            assert.match(read(root, path), /Generated by pnpm gen:resource probe-widgets\b/, path)
        }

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
        await generate({ root, name: 'probe-widgets', migration: false, log: silent })
        const migrations = 'packages/backend/src/drizzle/migrations'
        for (const folder of ['20260101000000_create_probe_widgets', '20260101000000_other']) {
            mkdirSync(join(root, migrations, folder))
            writeFileSync(
                join(root, migrations, folder, 'migration.sql'),
                'CREATE TABLE "probe_widgets" ();\n',
            )
        }
        const { removed } = remove({ root, name: 'probe-widgets', log: silent })
        assert.ok(removed.includes(`${migrations}/20260101000000_create_probe_widgets`))
        assert.ok(existsSync(join(root, migrations, '20260101000000_other')))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('takes back what it wrote when a registration point is missing', async () => {
    const root = fixture()
    try {
        const http = 'packages/backend/src/app/routes/http-routes.ts'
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
