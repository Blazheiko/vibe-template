import { test } from 'node:test'
import assert from 'node:assert/strict'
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
    add,
    checkModules,
    installedModules,
    loadManifests,
    loadProfiles,
    manifestShapeProblems,
    parseArgs,
    planAdd,
    planStrip,
    strip,
    SUPPRESSIONS_FILE,
} from './modules.mjs'

// The module manifests of this tree, and strip / add on a temporary copy of the files they name:
// every file of the modules, the files that hold their slots, the env and package files and the
// manifests. This tree is the template the copy adds modules back from.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const manifests = loadManifests(ROOT)

/** Every path the copy needs: what strip and add read or write, and what the check reads. */
function fixturePaths() {
    const paths = new Set(['modules', SUPPRESSIONS_FILE])
    for (const manifest of manifests.values()) {
        for (const path of [...manifest.files, ...manifest.migrations, ...manifest.docs]) {
            paths.add(path.replace(/\/$/, ''))
        }
        for (const entry of manifest.slots) paths.add(entry.file)
        for (const edit of manifest.edits) paths.add(edit.file)
        for (const entry of manifest.inBase) paths.add(entry.path)
        if (manifest.env.file !== undefined) paths.add(manifest.env.file)
        for (const file of Object.keys(manifest.packages)) paths.add(file)
    }
    return [...paths]
}

function fixture() {
    const root = mkdtempSync(join(tmpdir(), 'modules-test-'))
    for (const path of fixturePaths()) {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        cpSync(join(ROOT, path), join(root, path), { recursive: true })
    }
    return root
}

/** Every file under `root` with its bytes (base64), folders included as entries. */
function snapshot(root) {
    const files = {}
    const walk = (rel) => {
        const abs = join(root, rel)
        for (const entry of readdirSync(abs)) {
            const path = rel === '' ? entry : `${rel}/${entry}`
            if (statSync(join(root, path)).isDirectory()) {
                files[`${path}/`] = ''
                walk(path)
            } else files[path] = readFileSync(join(root, path)).toString('base64')
        }
    }
    walk('')
    return files
}

const withFixture = (body) => {
    const root = fixture()
    try {
        body(root)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

test('the manifests and the profiles match this tree', () => {
    assert.deepEqual(checkModules(ROOT), [])
    assert.deepEqual(
        [...manifests.keys()],
        ['ai', 'oauth', 'push', 'pwa', 'sentry', 'support', 'themes'],
    )
    assert.deepEqual(manifests.get('support').requires, ['ai'])
    assert.deepEqual(manifests.get('oauth').requires, [])
    assert.deepEqual(manifests.get('push').requires, ['pwa'])
    assert.deepEqual(manifests.get('pwa').requires, [])
    assert.deepEqual(manifests.get('themes').requires, [])
    assert.deepEqual(manifests.get('sentry').requires, [])
    assert.deepEqual(loadProfiles(ROOT), {
        base: [],
        full: ['ai', 'support', 'oauth', 'pwa', 'push', 'sentry', 'themes'],
    })
    assert.deepEqual(installedModules(ROOT, manifests), [
        'ai',
        'oauth',
        'push',
        'pwa',
        'sentry',
        'support',
        'themes',
    ])
})

test('the fixture is checked like the tree', () => {
    withFixture((root) => assert.deepEqual(checkModules(root), []))
})

test('strip X && add X gives the files and slots back byte for byte: support, ai, both', () => {
    withFixture((root) => {
        const full = snapshot(root)

        strip({ root, names: ['themes'] })
        assert.equal(existsSync(join(root, 'packages/frontend/src/modules/themes')), false)
        const withoutThemes = snapshot(root)
        add({ root, names: ['themes'], source: ROOT })
        assert.deepEqual(snapshot(root), full, 'strip themes && add themes')
        strip({ root, names: ['themes'] })
        assert.deepEqual(snapshot(root), withoutThemes)

        strip({ root, names: ['sentry'] })
        assert.deepEqual(installedModules(root, manifests), [
            'ai',
            'oauth',
            'push',
            'pwa',
            'support',
        ])
        const withoutSentry = snapshot(root)
        add({ root, names: ['sentry'], source: ROOT })
        assert.deepEqual(snapshot(root), withoutThemes, 'strip sentry && add sentry')
        strip({ root, names: ['sentry'] })
        assert.deepEqual(snapshot(root), withoutSentry)

        strip({ root, names: ['support'] })
        assert.deepEqual(installedModules(root, manifests), ['ai', 'oauth', 'push', 'pwa'])
        assert.equal(existsSync(join(root, 'packages/frontend/src/modules/support')), false)
        // The landing names pgvector only with support, in every locale.
        for (const locale of ['en', 'uk', 'pl']) {
            const content = join(root, `packages/landing/src/content/${locale}.ts`)
            assert.doesNotMatch(readFileSync(content, 'utf8'), /pgvector/i, locale)
        }
        const withoutSupport = snapshot(root)

        strip({ root, names: ['ai'] })
        assert.deepEqual(installedModules(root, manifests), ['oauth', 'push', 'pwa'])
        const withoutAi = snapshot(root)

        strip({ root, names: ['push'] })
        assert.deepEqual(installedModules(root, manifests), ['oauth', 'pwa'])
        const withoutPush = snapshot(root)

        // push requires pwa: pwa goes after it.
        strip({ root, names: ['pwa'] })
        assert.deepEqual(installedModules(root, manifests), ['oauth'])
        assert.equal(existsSync(join(root, 'packages/frontend/src/service-worker.ts')), false)
        const withoutPwa = snapshot(root)

        strip({ root, names: ['oauth'] })
        assert.deepEqual(installedModules(root, manifests), [])
        assert.equal(existsSync(join(root, 'packages/backend/src/app/modules')), false)
        assert.equal(existsSync(join(root, 'packages/frontend/src/modules')), false)
        const http = readFileSync(
            join(root, 'packages/backend/src/app/http/http-routes.ts'),
            'utf8',
        )
        assert.doesNotMatch(http, /ModuleRoutes/)
        assert.match(http, /\/\/ @module-imports\n\n/)
        assert.match(http, /\/\/ @module-slot routes\n {4}\.\.\.adminRoutes,/)
        // The suppressions of the module files went with them; those of base files stay.
        const moduleFile = (file) =>
            [...manifests.values()].some((manifest) =>
                manifest.files.some((path) =>
                    path.endsWith('/') ? file.startsWith(path) : file === path,
                ),
            )
        const fullSuppressions = Object.keys(
            JSON.parse(readFileSync(join(ROOT, SUPPRESSIONS_FILE), 'utf8')),
        )
        assert.ok(fullSuppressions.some(moduleFile), 'the template suppresses module files')
        assert.deepEqual(
            Object.keys(JSON.parse(readFileSync(join(root, SUPPRESSIONS_FILE), 'utf8'))),
            fullSuppressions.filter((file) => !moduleFile(file)),
        )
        // The base tree holds no module and still passes the slot checks it can: every anchor
        // is there.
        assert.deepEqual(
            planAdd(root, ['ai', 'support', 'oauth', 'pwa', 'push', 'sentry', 'themes'], ROOT)
                .problems,
            [],
        )

        add({ root, names: ['oauth'], source: ROOT })
        assert.deepEqual(snapshot(root), withoutPwa, 'strip oauth && add oauth')

        add({ root, names: ['pwa'], source: ROOT })
        assert.deepEqual(snapshot(root), withoutPush, 'strip pwa && add pwa')

        add({ root, names: ['push'], source: ROOT })
        assert.deepEqual(snapshot(root), withoutAi, 'strip push && add push')

        add({ root, names: ['ai'], source: ROOT })
        assert.deepEqual(snapshot(root), withoutSupport, 'strip ai && add ai')

        add({ root, names: ['support'], source: ROOT })
        assert.deepEqual(snapshot(root), withoutSentry, 'strip support && add support')
        add({ root, names: ['sentry'], source: ROOT })
        assert.deepEqual(snapshot(root), withoutThemes)
        add({ root, names: ['themes'], source: ROOT })
        assert.deepEqual(snapshot(root), full)

        strip({ root, names: ['ai', 'support', 'oauth', 'push', 'pwa', 'sentry', 'themes'] })
        add({
            root,
            names: ['themes', 'sentry', 'push', 'pwa', 'oauth', 'support', 'ai'],
            source: ROOT,
        })
        assert.deepEqual(snapshot(root), full, 'strip all && add oauth support ai')
        assert.deepEqual(checkModules(root), [])
    })
})

test('the slot order does not depend on the order modules come back in', () => {
    withFixture((root) => {
        const full = snapshot(root)
        strip({ root, names: ['support', 'ai', 'oauth', 'push', 'pwa', 'sentry', 'themes'] })
        add({ root, names: ['themes'], source: ROOT })
        add({ root, names: ['sentry'], source: ROOT })
        add({ root, names: ['pwa'], source: ROOT })
        add({ root, names: ['push'], source: ROOT })
        add({ root, names: ['oauth'], source: ROOT })
        add({ root, names: ['ai'], source: ROOT })
        add({ root, names: ['support'], source: ROOT })
        assert.deepEqual(snapshot(root), full)
    })
})

test('add support without ai stops before any change and names ai', () => {
    withFixture((root) => {
        strip({ root, names: ['ai', 'support'] })
        const before = snapshot(root)
        assert.throws(
            () => add({ root, names: ['support'], source: ROOT }),
            /Refusing to add support; nothing was changed[\s\S]*support requires ai/,
        )
        assert.deepEqual(snapshot(root), before)
    })
})

test('strip ai while support stays stops before any change', () => {
    withFixture((root) => {
        const before = snapshot(root)
        assert.throws(
            () => strip({ root, names: ['ai'] }),
            /Refusing to strip ai; nothing was changed[\s\S]*support requires ai/,
        )
        assert.deepEqual(snapshot(root), before)
    })
})

test('a fault half-way through strip or add leaves the tree as it was', () => {
    withFixture((root) => {
        const full = snapshot(root)
        const stripSteps =
            planStrip(root, ['ai', 'support']).writes.length +
            planStrip(root, ['ai', 'support']).deletes.length +
            1
        for (let step = 0; step < stripSteps; step++) {
            assert.throws(
                () => strip({ root, names: ['ai', 'support'], faultAt: step }),
                /Stripping ai support failed and was undone: fault injected/,
                `strip, step ${String(step)}`,
            )
            assert.deepEqual(snapshot(root), full, `strip, step ${String(step)}`)
        }
        strip({ root, names: ['ai', 'support'] })
        const base = snapshot(root)
        const addSteps = planAdd(root, ['ai', 'support'], ROOT).writes.length + 1
        // Every write is a step; check the first, a few in the middle and the last ones.
        const steps = [0, 1, Math.floor(addSteps / 2), addSteps - 2, addSteps - 1]
        for (const step of steps) {
            assert.throws(
                () => add({ root, names: ['ai', 'support'], source: ROOT, faultAt: step }),
                /Adding ai support failed and was undone: fault injected/,
                `add, step ${String(step)}`,
            )
            assert.deepEqual(snapshot(root), base, `add, step ${String(step)}`)
        }
    })
})

test('add refuses a file already taken, a missing slot and a module already there', () => {
    withFixture((root) => {
        assert.deepEqual(planAdd(root, ['ai'], ROOT).problems, ['ai is in this tree already'])
        strip({ root, names: ['support'] })
        const jobs = 'packages/backend/src/app/http/ws-routes.ts'
        const text = readFileSync(join(root, jobs), 'utf8')
        writeFileSync(join(root, jobs), text.replace('    // @module-slot ws-routes\n', ''))
        mkdirSync(join(root, 'packages/frontend/src/modules/support'), { recursive: true })
        writeFileSync(join(root, 'packages/frontend/src/modules/support/index.ts'), 'mine\n')
        const before = snapshot(root)
        assert.throws(
            () => add({ root, names: ['support'], source: ROOT }),
            (error) =>
                /nothing was changed/.test(error.message) &&
                /ws-routes\.ts: no \/\/ @module-slot ws-routes/.test(error.message) &&
                /frontend\/src\/modules\/support\/index\.ts is taken/.test(error.message),
        )
        assert.deepEqual(snapshot(root), before)
    })
})

test('strip and add refuse an edit whose text was changed by hand', () => {
    withFixture((root) => {
        const landing = join(root, 'packages/landing/src/content/pl.ts')
        writeFileSync(landing, readFileSync(landing, 'utf8').replace('i pgvector', 'oraz pgvector'))
        const before = snapshot(root)
        assert.throws(() => strip({ root, names: ['support'] }), /pl\.ts: .*exactly once/)
        assert.deepEqual(snapshot(root), before)
        assert.match(checkModules(root).join('\n'), /pl\.ts holds .* 0 times/)
    })
})

test('strip refuses slot lines changed by hand', () => {
    withFixture((root) => {
        const file = 'packages/backend/src/app/scheduler/jobs/index.ts'
        const text = readFileSync(join(root, file), 'utf8')
        writeFileSync(
            join(root, file),
            text.replace('    ...aiModuleJobs,', '    ...aiModuleJobs, // mine'),
        )
        assert.throws(
            () => strip({ root, names: ['ai', 'support'] }),
            /jobs\/index\.ts: the lines of ai are not under \/\/ @module-slot jobs/,
        )
    })
})

test('the check names what does not hold', () => {
    withFixture((root) => {
        const write = (path, text) => {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), text)
        }
        const manifestPath = 'modules/ai/module.json'
        const ai = JSON.parse(readFileSync(join(root, manifestPath), 'utf8'))
        ai.files.push('packages/backend/src/app/features/support/', 'packages/backend/src/nope.ts')
        ai.slots.push({
            file: 'packages/backend/src/app/http/ws-routes.ts',
            slot: 'nowhere',
            lines: ['x'],
        })
        ai.env.variables.push('AI_NOT_THERE')
        ai.packages['packages/backend/package.json'].dependencies.push('left-pad')
        write(manifestPath, JSON.stringify(ai))
        write('packages/backend/src/app/modules/stray/index.ts', '')
        write('modules/profiles.json', JSON.stringify({ base: ['support'], full: ['ai'] }))
        const problems = checkModules(root).join('\n')
        for (const expected of [
            /features\/support\/ \(ai\) and [^\n]*features\/support\/ \(support\) name the same files/,
            /ai: packages\/backend\/src\/nope\.ts does not exist/,
            /ws-routes\.ts: no \/\/ @module-slot nowhere/,
            /ai: AI_NOT_THERE is not in/,
            /ai: left-pad is not a dependency/,
            /modules\/stray\/index\.ts: no manifest modules\/stray/,
            /base has support without ai/,
            /full lacks oauth, push, pwa, sentry, support, themes/,
        ]) {
            assert.match(problems, expected)
        }
    })
})

test('the profiles are required in the template, not in a project with .template.json', () => {
    withFixture((root) => {
        rmSync(join(root, 'modules/profiles.json'))
        assert.match(checkModules(root).join('\n'), /profiles\.json does not exist/)
        writeFileSync(join(root, '.template.json'), '{}\n')
        assert.doesNotMatch(checkModules(root).join('\n'), /profiles\.json/)
    })
})

test('the check names a slot whose lines are missing or moved', () => {
    withFixture((root) => {
        const file = 'packages/backend/src/app/start/validate-runtime-config.ts'
        const text = readFileSync(join(root, file), 'utf8')
        writeFileSync(
            join(root, file),
            text.replace(
                '    // @module-slot config\n    aiModuleConfigCheck,\n',
                '    // @module-slot config\n',
            ),
        )
        assert.match(
            checkModules(root).join('\n'),
            /validate-runtime-config\.ts: the lines of ai are not right under \/\/ @module-slot config/,
        )
    })
})

test('a manifest of the wrong shape is named', () => {
    assert.deepEqual(manifestShapeProblems({ name: 'x' }, 'y').length > 5, true)
    assert.match(manifestShapeProblems([], 'x')[0], /not a JSON object/)
    const ai = manifests.get('ai')
    assert.deepEqual(manifestShapeProblems(ai, 'ai'), [])
    assert.match(
        manifestShapeProblems({ ...ai, slots: [{ file: 'a', slot: 'b', lines: [] }] }, 'ai').join(),
        /slots/,
    )
})

test('parses the command line', () => {
    assert.deepEqual(parseArgs(['add', 'ai', 'support', '--from', '/t', '--root', '/p']), {
        command: 'add',
        names: ['ai', 'support'],
        root: '/p',
        from: '/t',
    })
    assert.throws(() => parseArgs(['strip', '--root']), /--root needs a value/)
    assert.throws(() => parseArgs(['strip', '--bogus']), /unknown option --bogus/)
})
