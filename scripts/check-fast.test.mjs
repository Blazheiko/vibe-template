import { test } from 'node:test'
import assert from 'node:assert/strict'

import { packageOf, planChecks } from './check-fast.mjs'

const names = (paths) => planChecks(paths).map((step) => step.name)

test('maps paths to workspace packages', () => {
    assert.equal(packageOf('packages/backend/src/index.ts'), 'backend')
    assert.equal(packageOf('packages/api-playground/src/main.ts'), 'api-playground')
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
        'typecheck api-playground',
        'test shared',
        'test backend',
        'test frontend',
        'test landing',
        'test api-playground',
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
    assert.deepEqual(names(['Makefile']), ['Makefile'])
    assert.deepEqual(names(['docker-compose.yml']), ['compose'])
    assert.ok(names(['packages/backend/.env.example']).includes('compose'))
    assert.ok(names(['scripts/doctor.sh']).includes('test scripts'))
    assert.ok(names(['packages/backend/src/database/schema.ts']).includes('migration drift'))
    assert.ok(!names(['packages/backend/src/app/x.ts']).includes('migration drift'))
})

test('a docs page is formatted only; the docs config is typechecked and tested', () => {
    assert.deepEqual(names(['documentation/en/guide/workflow.md']), ['format'])
    assert.deepEqual(names(['documentation/.vitepress/config.ts']), [
        'format',
        'lint',
        'typecheck documentation',
        'test documentation',
    ])
})
