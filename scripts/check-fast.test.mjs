import { test } from 'node:test'
import assert from 'node:assert/strict'

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
    changedPaths,
    chooseBase,
    packageOf,
    parseNameStatus,
    planChecks,
    splitNul,
} from './check-fast.mjs'

const names = (paths, deleted = []) => planChecks(paths, deleted).map((step) => step.name)

test('maps paths to workspace packages', () => {
    assert.equal(packageOf('packages/backend/src/index.ts'), 'backend')
    assert.equal(packageOf('packages/landing/src/main.ts'), 'landing')
    // A folder that is not a workspace package (the playground left the monorepo, feat-425).
    assert.equal(packageOf('packages/api-playground/src/main.ts'), null)
    assert.equal(packageOf('documentation/en/index.md'), null)
    assert.equal(packageOf('scripts/check-fast.mjs'), null)
    assert.equal(packageOf('Makefile'), null)
    assert.equal(packageOf('packages/backend/README.md'), null)
    assert.equal(packageOf('packages/backend/.env.optional.example'), null)
    assert.equal(packageOf('documentation/.vitepress/config.ts'), 'documentation')
})

test('nothing changed, nothing to run', () => {
    assert.deepEqual(planChecks([]), [])
})

test('a backend file: format, lint, typecheck and tests of backend only', () => {
    assert.deepEqual(names(['packages/backend/src/app/x.ts']), [
        'format',
        'lint',
        'typecheck backend',
        'test backend',
    ])
})

test('a shared file builds shared first and checks every package that imports it', () => {
    assert.deepEqual(names(['packages/shared/src/limits/index.ts']), [
        'format',
        'build shared',
        'lint',
        'typecheck shared',
        'typecheck backend',
        'typecheck frontend',
        'typecheck landing',
        'test shared',
        'test backend',
        'test frontend',
        'test landing',
    ])
})

test('format and lint get only the files they handle', () => {
    const steps = planChecks([
        'packages/frontend/src/App.vue',
        'packages/frontend/public/logo.png',
        'README.md',
    ])
    assert.deepEqual(steps.find((s) => s.name === 'format').command.slice(-2), [
        'packages/frontend/src/App.vue',
        'README.md',
    ])
    assert.deepEqual(steps.find((s) => s.name === 'lint').command.slice(-1), [
        'packages/frontend/src/App.vue',
    ])
})

test('repository checks follow their inputs', () => {
    assert.deepEqual(names(['Makefile']), ['Makefile', 'skills'])
    assert.deepEqual(names(['docker-compose.yml']), ['compose'])
    assert.deepEqual(names(['.claude/skills/demo/SKILL.md']), ['skills', 'format'])
    assert.ok(names(['packages/backend/.env.example']).includes('compose'))
    assert.ok(names(['packages/frontend/package.json']).includes('skills'))
    assert.ok(names(['scripts/doctor.sh']).includes('test scripts'))
    assert.ok(names(['packages/backend/src/database/schema.ts']).includes('migration drift'))
    assert.ok(!names(['packages/backend/src/app/x.ts']).includes('migration drift'))
})

test('a docs page is formatted only; the docs config is typechecked and tested', () => {
    assert.deepEqual(names(['documentation/en/guide/workflow.md']), ['format'])
    assert.deepEqual(names(['documentation/.vitepress/config.ts']), [
        'skills',
        'format',
        'lint',
        'typecheck documentation',
        'test documentation',
    ])
})

test('a deleted file still checks its package, without format or lint', () => {
    assert.deepEqual(names([], ['packages/backend/src/app/gone.ts']), [
        'skills',
        'typecheck backend',
        'test backend',
    ])
})

test('workspace-wide inputs check every package', () => {
    for (const path of ['tsconfig.base.json', 'pnpm-lock.yaml', 'package.json', '.nvmrc']) {
        const steps = names([path])
        assert.ok(steps.includes('build shared'), path)
        for (const pkg of ['shared', 'backend', 'frontend', 'landing', 'documentation']) {
            assert.ok(
                steps.includes(`typecheck ${pkg}`) && steps.includes(`test ${pkg}`),
                `${path}: ${pkg}`,
            )
        }
        assert.ok(steps.includes('test scripts'), path)
    }
})

test('an ESLint or Prettier config change runs the full lint or format check', () => {
    const lint = planChecks(['packages/frontend/eslint.config.ts']).find((s) => s.name === 'lint')
    assert.deepEqual(lint.command, ['pnpm', 'lint'])
    assert.deepEqual(
        planChecks(['scripts/eslint-rules/no-x.mjs']).find((s) => s.name === 'lint').command,
        ['pnpm', 'lint'],
    )
    // The suppressions are counted against the whole tree: a lint of the changed files only would
    // not see an entry that went stale elsewhere.
    assert.deepEqual(
        planChecks(['eslint-suppressions.json']).find((s) => s.name === 'lint').command,
        ['pnpm', 'lint'],
    )
    assert.deepEqual(planChecks(['.prettierrc.json']).find((s) => s.name === 'format').command, [
        'pnpm',
        'format:check',
    ])
})

test('NUL-separated git output keeps non-ASCII paths and statuses', () => {
    assert.deepEqual(splitNul('a.ts\0packages/backend/src/файл.ts\0'), [
        'a.ts',
        'packages/backend/src/файл.ts',
    ])
    assert.deepEqual(parseNameStatus('M\0a.ts\0D\0b/файл.ts\0'), [
        { status: 'M', path: 'a.ts' },
        { status: 'D', path: 'b/файл.ts' },
    ])
})

test('the base: BASE, else origin/dev, else origin/HEAD, else none', () => {
    const has =
        (...refs) =>
        (ref) =>
            refs.includes(ref)
    assert.equal(chooseBase({ envBase: 'x', exists: has(), originHead: null }), 'x')
    assert.equal(
        chooseBase({
            envBase: '',
            exists: has('origin/dev', 'origin/main'),
            originHead: 'origin/main',
        }),
        'origin/dev',
    )
    assert.equal(
        chooseBase({ envBase: undefined, exists: has('origin/main'), originHead: 'origin/main' }),
        'origin/main',
    )
    assert.equal(chooseBase({ envBase: undefined, exists: has(), originHead: null }), null)
})

test('changedPaths in a real repository: deleted, renamed away and Unicode paths', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-fast-'))
    const run = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' })
    const cwd = process.cwd()
    try {
        run('init', '-q')
        mkdirSync(join(dir, 'packages/backend/src'), { recursive: true })
        writeFileSync(join(dir, 'packages/backend/src/a.ts'), 'a\n')
        writeFileSync(join(dir, 'packages/backend/src/файл.ts'), 'b\n')
        run('add', '-A')
        run('-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-qm', 'init')
        run('branch', 'base')
        rmSync(join(dir, 'packages/backend/src/a.ts'))
        writeFileSync(join(dir, 'packages/backend/src/файл.ts'), 'c\n')
        writeFileSync(join(dir, 'packages/backend/src/новий.ts'), 'd\n')
        process.chdir(dir)
        assert.deepEqual(changedPaths('base'), {
            existing: ['packages/backend/src/новий.ts', 'packages/backend/src/файл.ts'],
            deleted: ['packages/backend/src/a.ts'],
        })
    } finally {
        process.chdir(cwd)
        rmSync(dir, { recursive: true, force: true })
    }
})

test('changedPaths keeps a staged change that the working tree undid', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-fast-staged-'))
    const run = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' })
    const cwd = process.cwd()
    try {
        run('init', '-q')
        mkdirSync(join(dir, 'packages/backend/src'), { recursive: true })
        writeFileSync(join(dir, 'packages/backend/src/a.ts'), 'a\n')
        run('add', '-A')
        run('-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-qm', 'init')
        run('branch', 'base')
        writeFileSync(join(dir, 'packages/backend/src/a.ts'), 'b\n')
        run('add', 'packages/backend/src/a.ts')
        writeFileSync(join(dir, 'packages/backend/src/a.ts'), 'a\n')
        process.chdir(dir)
        assert.deepEqual(changedPaths('base'), {
            existing: ['packages/backend/src/a.ts'],
            deleted: [],
        })
    } finally {
        process.chdir(cwd)
        rmSync(dir, { recursive: true, force: true })
    }
})
