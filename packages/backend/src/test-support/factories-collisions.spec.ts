import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

import { emailKeyOf, phonePrefixOf, relativeTestPath } from './factories/file-key.js'
import { findFactorySalts } from './factories/source-scan.js'

// Every PG test file of a run writes into one database, and the factories tell the files apart
// by a key derived from the file path and salt: 12 hex characters in emails, 6 digits in phones.
// The phone space is small enough for two keys to meet, so this reads the salt of every
// createFactories call in every *.pg.test.ts (source-scan.ts, from the AST) and fails on a
// shared key. The fix is a salt: `createFactories(import.meta.url, { salt: '1' })`. Options that
// cannot be read statically fail too, instead of counting as no salt.

const srcDir = fileURLToPath(new URL('../', import.meta.url))

const pgTestFiles = (): string[] =>
    readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.pg.test.ts'))
        .map((file) => join(srcDir, file))
        .sort()

interface FactoryKey {
    /** `<path>` or `<path> (salt "<salt>")`. */
    label: string
    email: string
    phone: string
}

const scan = (): { keys: FactoryKey[]; problems: string[] } => {
    const keys: FactoryKey[] = []
    const problems: string[] = []
    for (const file of pgTestFiles()) {
        const path = relativeTestPath(pathToFileURL(file).href)
        const found = findFactorySalts(path, readFileSync(file, 'utf8'))
        problems.push(...found.problems.map((problem) => `${path} ${problem}`))
        for (const salt of new Set(found.salts)) {
            keys.push({
                label: salt === '' ? path : `${path} (salt "${salt}")`,
                email: emailKeyOf(path, salt),
                phone: phonePrefixOf(path, salt),
            })
        }
    }
    return { keys, problems }
}

const duplicates = (keys: readonly FactoryKey[], kind: 'email' | 'phone'): string[] => {
    const seen = new Map<string, string>()
    const found: string[] = []
    for (const key of keys) {
        const other = seen.get(key[kind])
        if (other !== undefined)
            found.push(`${other} and ${key.label} share ${kind} key ${key[kind]}`)
        else seen.set(key[kind], key.label)
    }
    return found
}

describe('factory keys of PG test files', () => {
    const { keys, problems } = scan()

    it('finds the factories of the PG test files', () => {
        expect(keys.length).toBeGreaterThan(0)
    })

    it('reads the options of every createFactories call', () => {
        expect(problems).toEqual([])
    })

    it('gives every file and salt its own email key', () => {
        expect(duplicates(keys, 'email')).toEqual([])
    })

    it('gives every file and salt its own phone prefix', () => {
        expect(duplicates(keys, 'phone')).toEqual([])
    })

    it('derives the key from the path relative to src/', () => {
        expect(relativeTestPath(pathToFileURL(join(srcDir, 'app/x/y.pg.test.ts')).href)).toBe(
            'app/x/y.pg.test.ts',
        )
    })

    it('changes both keys with the salt', () => {
        const path = 'app/x/y.pg.test.ts'
        expect(emailKeyOf(path, '1')).not.toBe(emailKeyOf(path))
        expect(phonePrefixOf(path, '1')).not.toBe(phonePrefixOf(path))
        expect(phonePrefixOf(path)).toMatch(/^\d{6}$/)
    })
})

describe('findFactorySalts', () => {
    const read = (call: string): ReturnType<typeof findFactorySalts> =>
        findFactorySalts('x.pg.test.ts', `const factories = ${call}`)

    it('reads no salt and a literal salt in any quotes', () => {
        expect(read('createFactories(import.meta.url)')).toEqual({ salts: [''], problems: [] })
        expect(read(`createFactories(import.meta.url, { salt: '1' })`).salts).toEqual(['1'])
        expect(read(`createFactories(import.meta.url, { salt: "2" })`).salts).toEqual(['2'])
        expect(read('createFactories(import.meta.url, { salt: `3` })').salts).toEqual(['3'])
    })

    it('reports options it cannot read instead of taking them as no salt', () => {
        expect(read('createFactories(import.meta.url, { salt: SALT })').problems).toHaveLength(1)
        expect(read('createFactories(import.meta.url, options)').problems).toHaveLength(1)
        expect(read('createFactories(import.meta.url, { salt: `${x}` })').problems).toHaveLength(1)
        expect(
            read(`createFactories(import.meta.url, { salt: '1', other: 2 })`).problems,
        ).toHaveLength(1)
    })
})
