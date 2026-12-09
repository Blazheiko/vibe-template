import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { driftConfigSource, hashTree, listEntries, newEntries } from './migration-drift.js'

describe('newEntries', () => {
    it('returns the entries that appeared, in their order', () => {
        expect(newEntries(['a', 'b'], ['a', 'b', 'c', 'd'])).toEqual(['c', 'd'])
    })

    it('returns nothing when nothing appeared', () => {
        expect(newEntries(['a', 'b'], ['a', 'b'])).toEqual([])
    })
})

describe('hashTree and listEntries', () => {
    let dir: string

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'migration-drift-spec-'))
        mkdirSync(join(dir, '20260101000000_b'))
        mkdirSync(join(dir, '20260101000000_a'))
        writeFileSync(join(dir, '20260101000000_a', 'migration.sql'), 'CREATE TABLE a ();\n')
        writeFileSync(join(dir, '20260101000000_a', 'snapshot.json'), '{}\n')
        writeFileSync(join(dir, '20260101000000_b', 'migration.sql'), 'CREATE TABLE b ();\n')
    })

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true })
    })

    it('lists the top-level entries sorted', () => {
        expect(listEntries(dir)).toEqual(['20260101000000_a', '20260101000000_b'])
    })

    it('is stable for the same tree', () => {
        expect(hashTree(dir)).toBe(hashTree(dir))
    })

    it('changes when a file is edited', () => {
        const before = hashTree(dir)
        writeFileSync(join(dir, '20260101000000_a', 'snapshot.json'), '{"x":1}\n')
        expect(hashTree(dir)).not.toBe(before)
    })

    it('changes when a file is added', () => {
        const before = hashTree(dir)
        writeFileSync(join(dir, '20260101000000_b', 'snapshot.json'), '{}\n')
        expect(hashTree(dir)).not.toBe(before)
    })

    it('changes when an empty folder is added', () => {
        const before = hashTree(dir)
        mkdirSync(join(dir, '20260102000000_c'))
        expect(hashTree(dir)).not.toBe(before)
    })

    it('changes when a file is renamed with the same content', () => {
        const before = hashTree(dir)
        renameSync(
            join(dir, '20260101000000_b', 'migration.sql'),
            join(dir, '20260101000000_b', 'other.sql'),
        )
        expect(hashTree(dir)).not.toBe(before)
    })
})

describe('driftConfigSource', () => {
    it('writes a config with no imports and no database credentials', () => {
        const source = driftConfigSource({ schema: '/repo/schema.ts', out: '/tmp/x/migrations' })
        expect(source).not.toMatch(/import|dbCredentials|process\.env/)
        expect(source).toContain('"schema": "/repo/schema.ts"')
        expect(source).toContain('"out": "/tmp/x/migrations"')
        expect(source).toContain('"dialect": "postgresql"')
    })

    it('takes the base schema and the module schema glob as a list', () => {
        const source = driftConfigSource({
            schema: ['/repo/schema.ts', '/repo/modules/*.ts'],
            out: '/tmp/x/migrations',
        })
        expect(source).toContain('"/repo/schema.ts",')
        expect(source).toContain('"/repo/modules/*.ts"')
    })

    it('escapes quotes in paths', () => {
        expect(driftConfigSource({ schema: "/it's/schema.ts", out: '/a"b' })).toContain(
            '"out": "/a\\"b"',
        )
    })
})
