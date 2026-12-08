import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { conflicts, generate, namesOf, parseArgs, remove, singularOf } from './gen-resource.mjs'

// The generator against a copy of the files it reads and edits, taken from this tree, under a
// name no feature takes (the tree may hold a generated demo-items during an acceptance run): no
// drizzle-kit (the migration is checked by the acceptance run, see
// documentation/en/backend/gen-resource.md), no network.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EDITED = [
    'packages/backend/src/database/ids.ts',
    'packages/backend/src/database/schema.ts',
    'packages/backend/src/app/routes/http-routes.ts',
    'packages/shared/src/contracts/index.ts',
    'packages/shared/src/schemas/index.ts',
    'packages/shared/src/responses/index.ts',
]

/** A temporary root with the edited files and the contracts the name check reads. */
function fixture() {
    const root = mkdtempSync(join(tmpdir(), 'gen-resource-test-'))
    for (const path of EDITED) {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        cpSync(join(ROOT, path), join(root, path))
    }
    cpSync(
        join(ROOT, 'packages/shared/src/contracts'),
        join(root, 'packages/shared/src/contracts'),
        { recursive: true },
    )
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
})

test('refuses a name that is not kebab-case, too long, or with no plural', () => {
    for (const name of ['DemoItems', 'demo_items', 'demo--items', '-items', '1items', '']) {
        assert.throws(() => namesOf(name), /kebab-case/, name)
    }
    assert.throws(() => namesOf(`${'a'.repeat(40)}s`), /longer than 40/)
    assert.throws(() => namesOf('data'), /--singular/)
    assert.throws(() => namesOf('notes', 'Note'), /--singular "Note"/)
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
})

test('refuses names that an existing feature holds', () => {
    const root = fixture()
    try {
        assert.deepEqual(conflicts(root, namesOf('probe-widgets')), [])
        const taken = conflicts(root, namesOf('notifications'))
        assert.ok(taken.some((line) => line.includes('table notifications exists')))
        assert.ok(taken.some((line) => line.includes('the path /notifications is taken')))
        assert.ok(conflicts(root, namesOf('push-subscriptions')).length > 0)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('writes a feature, refuses to write it twice, and removes it to the byte', async () => {
    const root = fixture()
    try {
        const before = Object.fromEntries(EDITED.map((path) => [path, read(root, path)]))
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
        assert.equal(written.length, 14)
        assert.deepEqual(edited, EDITED)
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
        assert.match(
            read(root, 'packages/shared/src/contracts/index.ts'),
            /export \{ probeWidgetContracts \} from '\.\/probe-widgets\.js'/,
        )

        // Five owner-scoped routes, every one in an authenticated group.
        const routes = read(root, `${feature}/routes.ts`)
        assert.equal(routes.match(/defineAuthenticatedRoute\(\{/g)?.length, 5)
        assert.match(routes, /authenticatedGroup\(\{/)
        assert.match(routes, /middlewares: \['session_web', 'csrf_guard'\]/)
        // Prettier wraps by the length of the names: compared with the whitespace collapsed.
        const contract = read(root, 'packages/shared/src/contracts/probe-widgets.ts')
            .replace(/\s+/g, ' ')
            .replace(/\( /g, '(')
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
                /^---\nsidebar:\n {4}group: backend\n {4}order: 1000\n---\n\n# Probe widgets\n/,
            )
        }

        await assert.rejects(
            generate({ root, name: 'probe-widgets', migration: false, log: silent }),
            /Cannot generate probe-widgets:[\s\S]*packages\/backend\/src\/app\/features\/probe-widgets exists/,
        )

        remove({ root, name: 'probe-widgets', log: silent })
        for (const path of written) assert.equal(existsSync(join(root, path)), false, path)
        for (const path of EDITED) assert.equal(read(root, path), before[path], path)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('removes the migration folder of the feature, and leaves the others', () => {
    const root = fixture()
    try {
        const migrations = 'packages/backend/src/drizzle/migrations'
        for (const folder of ['20260101000000_create_probe_widgets', '20260101000000_other']) {
            mkdirSync(join(root, migrations, folder))
        }
        const { removed } = remove({ root, name: 'probe-widgets', force: true, log: silent })
        assert.deepEqual(removed, [`${migrations}/20260101000000_create_probe_widgets`])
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
        const { writeFileSync } = await import('node:fs')
        writeFileSync(join(root, http), without)
        const ids = read(root, 'packages/backend/src/database/ids.ts')

        await assert.rejects(
            generate({ root, name: 'probe-widgets', migration: false, log: silent }),
            /cannot find where to add the routes/,
        )
        assert.equal(
            existsSync(join(root, 'packages/backend/src/app/features/probe-widgets')),
            false,
        )
        assert.equal(read(root, 'packages/backend/src/database/ids.ts'), ids)
        assert.equal(read(root, http), without)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
