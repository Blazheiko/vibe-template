import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Dev servers resolve `shared` with the `shared-source` condition (frontend and playground Vite,
// backend `tsx watch --conditions`), so a change in src/ shows up without rebuilding. Everything
// else (start, Docker, typecheck, tests, vite build) has no such condition and stays on dist/.
const CONDITION = 'shared-source'
const pkgDir = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const entries = Object.entries(pkg.exports)

test('every export resolves to src/ first under the shared-source condition', () => {
    assert.ok(entries.length > 0)
    for (const [subpath, target] of entries) {
        // Condition order is significant: a key after `import` would never be picked.
        assert.equal(Object.keys(target)[0], CONDITION, subpath)
        const source = target[CONDITION]
        assert.match(source, /^\.\/src\/.+\.ts$/, subpath)
        // A pattern (`./features/*/contract`) names no one file: its files are checked below.
        if (subpath.includes('*')) continue
        assert.ok(existsSync(new URL(source, `file://${pkgDir}`)), `${subpath}: ${source}`)
    }
})

// A feature folder of src/features/ is imported by its path, with no index: its two files are
// the only modules the `./features/*/…` patterns export.
test('the feature folders are exported by pattern, contract.ts and schemas.ts', async () => {
    const { foldersWithoutContract } = await import('./feature-folders.js')
    const patterns = entries.filter(([subpath]) => subpath.includes('*')).map(([s]) => s)
    assert.deepEqual(patterns.sort(), ['./features/*/contract', './features/*/schemas'])
    assert.deepEqual(foldersWithoutContract(new URL('../src/features/', import.meta.url)), [])
})

test('a feature folder without contract.ts is named', async () => {
    const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { pathToFileURL } = await import('node:url')
    const { foldersWithoutContract } = await import('./feature-folders.js')
    const root = mkdtempSync(join(tmpdir(), 'shared-features-'))
    try {
        mkdirSync(join(root, 'notes'))
        writeFileSync(join(root, 'notes', 'contract.ts'), 'export {}\n')
        mkdirSync(join(root, 'drafts'))
        writeFileSync(join(root, 'drafts', 'schemas.ts'), 'export {}\n')
        assert.deepEqual(foldersWithoutContract(pathToFileURL(`${root}/`)), ['drafts'])
        assert.deepEqual(foldersWithoutContract(pathToFileURL(`${root}/missing/`)), [])
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
