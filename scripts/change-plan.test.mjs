import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    chmodSync,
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
import { join } from 'node:path'

import { applyPlan, createJournal, driftOf, runFailure, undoAndThrow } from './change-plan.mjs'

// The change-plan mechanism on a temporary tree: every step is undone on a failure, and the
// drift check reads the migrations through a copy.

function tree() {
    const root = mkdtempSync(join(tmpdir(), 'change-plan-test-'))
    const files = {
        'a/one.txt': 'one\n',
        'a/b/two.txt': 'two\n',
        'c/three.txt': 'three\n',
    }
    for (const [path, text] of Object.entries(files)) {
        mkdirSync(join(root, path, '..'), { recursive: true })
        writeFileSync(join(root, path), text)
    }
    return root
}

function snapshot(root) {
    const files = {}
    const walk = (rel) => {
        for (const entry of readdirSync(join(root, rel))) {
            const path = rel === '' ? entry : `${rel}/${entry}`
            if (statSync(join(root, path)).isDirectory()) {
                files[`${path}/`] = ''
                walk(path)
            } else files[path] = readFileSync(join(root, path), 'utf8')
        }
    }
    walk('')
    return files
}

const PLAN = {
    writes: [
        { path: 'a/one.txt', text: 'changed\n' },
        { path: 'new/deep/four.txt', text: 'four\n' },
        { path: 'c/bytes.bin', bytes: Buffer.from([0, 1, 2]) },
    ],
    deletes: ['a/b', 'c/three.txt'],
    prune: ['a/b'],
}

test('applies a plan: writes, deletions, then the empty folders', () => {
    const root = tree()
    try {
        applyPlan(root, PLAN, { label: 'Testing' })
        assert.deepEqual(snapshot(root), {
            'a/': '',
            'a/one.txt': 'changed\n',
            'c/': '',
            'c/bytes.bin': '\u0000\u0001\u0002',
            'new/': '',
            'new/deep/': '',
            'new/deep/four.txt': 'four\n',
        })
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('prunes the empty parents of what it removed, and keeps a parent that is not empty', () => {
    const root = tree()
    try {
        applyPlan(root, { deletes: ['a/b', 'a/one.txt'], prune: ['a/b', 'c/three.txt'] })
        assert.equal(existsSync(join(root, 'a')), false)
        assert.equal(existsSync(join(root, 'c/three.txt')), true)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('a fault before any step leaves the tree byte for byte as it was', () => {
    const root = tree()
    try {
        const before = snapshot(root)
        // 3 writes, 2 deletions, the pruning.
        for (let step = 0; step <= 5; step++) {
            assert.throws(
                () => applyPlan(root, PLAN, { label: 'Testing', faultAt: step }),
                /^Error: Testing failed and was undone: fault injected at step/,
                `step ${String(step)}`,
            )
            assert.deepEqual(snapshot(root), before, `step ${String(step)}`)
        }
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('deletesFirst replaces a folder by a file; modes are written and put back', () => {
    const root = tree()
    try {
        chmodSync(join(root, 'a/one.txt'), 0o755)
        const plan = {
            writes: [
                { path: 'a/b', text: 'a file now\n', mode: 0o600 },
                { path: 'a/one.txt', text: 'changed\n', mode: 0o644 },
            ],
            deletes: ['a/b/two.txt'],
            prune: ['a/b/two.txt'],
        }
        const mode = (path) => statSync(join(root, path)).mode & 0o777
        // The deletion and the pruning first, then the 2 writes: a fault at each is undone.
        for (let step = 0; step <= 3; step++) {
            assert.throws(() =>
                applyPlan(root, plan, { label: 'Testing', faultAt: step, deletesFirst: true }),
            )
            assert.equal(readFileSync(join(root, 'a/b/two.txt'), 'utf8'), 'two\n')
            assert.equal(mode('a/one.txt'), 0o755, `step ${String(step)}: the mode is put back`)
        }
        applyPlan(root, plan, { label: 'Testing', deletesFirst: true })
        assert.equal(readFileSync(join(root, 'a/b'), 'utf8'), 'a file now\n')
        assert.equal(mode('a/b'), 0o600)
        assert.equal(mode('a/one.txt'), 0o644)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('the journal keeps the first state of a path written twice, and tracked outside changes', () => {
    const root = tree()
    try {
        const before = snapshot(root)
        const journal = createJournal(root)
        journal.write('a/one.txt', 'first\n')
        journal.write('a/one.txt', 'second\n')
        journal.track('a/copied')
        mkdirSync(join(root, 'a/copied'), { recursive: true })
        writeFileSync(join(root, 'a/copied/file'), 'y')
        journal.remove('c')
        journal.undo()
        assert.deepEqual(snapshot(root), before)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('names the manual recovery when putting the tree back fails too', () => {
    const journal = {
        undo() {
            throw new Error('disk gone')
        },
    }
    assert.throws(
        () => undoAndThrow(journal, new Error('boom'), 'Testing'),
        (error) =>
            error instanceof AggregateError &&
            /Testing failed, and putting the tree back failed too: inspect git status and restore by hand \(git checkout, git clean\)/.test(
                error.message,
            ) &&
            error.errors[0].message === 'boom',
    )
    const original = new Error('as is')
    assert.throws(
        () => undoAndThrow({ undo: () => undefined }, original, 'Testing', { rethrow: true }),
        (error) => error === original,
    )
})

test(
    'a write that fails on the file system is undone with the steps before it',
    { skip: process.getuid?.() === 0 },
    () => {
        const root = tree()
        try {
            mkdirSync(join(root, 'locked'))
            chmodSync(join(root, 'locked'), 0o500)
            const before = snapshot(root)
            assert.throws(
                () =>
                    applyPlan(
                        root,
                        {
                            writes: [
                                { path: 'a/one.txt', text: 'x' },
                                { path: 'locked/f', text: 'y' },
                            ],
                        },
                        { label: 'Testing' },
                    ),
                /Testing failed and was undone: EACCES/,
            )
            chmodSync(join(root, 'locked'), 0o700)
            assert.deepEqual(snapshot(root), before)
        } finally {
            chmodSync(join(root, 'locked'), 0o700)
            rmSync(root, { recursive: true, force: true })
        }
    },
)

test('the drift check reads a copy of the migrations and reports what drizzle-kit would add', () => {
    const root = mkdtempSync(join(tmpdir(), 'change-plan-drift-'))
    const migrations = join(root, 'packages/backend/src/drizzle/migrations')
    try {
        mkdirSync(join(migrations, '20260101000000_init'), { recursive: true })
        writeFileSync(join(migrations, '20260101000000_init/migration.sql'), 'CREATE TABLE "a" ();')
        const kit =
            (sql) =>
            ({ out, schema }) => {
                assert.match(schema[0], /database\/schema\.ts$/)
                assert.match(schema[1], /database\/modules\/\*\.ts$/)
                if (sql !== undefined) {
                    mkdirSync(join(out, '20990101000000_drift'))
                    writeFileSync(join(out, '20990101000000_drift/migration.sql'), sql)
                }
                return { status: 0, stdout: '', stderr: '' }
            }
        assert.deepEqual(driftOf(root, kit()), { added: [], failure: null })
        assert.deepEqual(driftOf(root, kit('CREATE TABLE "b" ();')), {
            added: [{ name: '20990101000000_drift', sql: 'CREATE TABLE "b" ();' }],
            failure: null,
        })
        assert.deepEqual(readdirSync(migrations), ['20260101000000_init'])
        const failed = driftOf(root, () => ({ status: 1, stdout: 'out', stderr: 'err' }))
        assert.match(failed.failure, /exit code 1:\nout\nerr/)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
    assert.equal(runFailure({ status: 0 }), null)
})
