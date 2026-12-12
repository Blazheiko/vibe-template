import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { emailKeyOf, phonePrefixOf, relativeTestPath } from './factories/file-key.js'

// Every PG test file of a run writes into one database, and the factories tell the files apart
// by a key derived from the file path: 12 hex characters in emails, 6 digits in phones. The phone
// space is small enough for two files to meet, so this lists every *.pg.test.ts with the salt
// it passes to createFactories (if any) and fails on a shared key. The fix is a salt:
// `createFactories(import.meta.url, { salt: '1' })`.

const srcDir = fileURLToPath(new URL('../', import.meta.url))
const SALT = /createFactories\(\s*import\.meta\.url\s*,\s*\{\s*salt:\s*'([^']*)'\s*\}\s*\)/

const pgTestFiles = (): string[] =>
    readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.pg.test.ts'))
        .map((file) => join(srcDir, file))
        .sort()

interface FileKeys {
    path: string
    email: string
    phone: string
}

const keysOf = (file: string): FileKeys => {
    const path = relativeTestPath(pathToFileURL(file).href)
    const salt = SALT.exec(readFileSync(file, 'utf8'))?.[1] ?? ''
    return { path, email: emailKeyOf(path, salt), phone: phonePrefixOf(path, salt) }
}

const duplicates = (files: readonly FileKeys[], key: 'email' | 'phone'): string[] => {
    const seen = new Map<string, string>()
    const found: string[] = []
    for (const file of files) {
        const other = seen.get(file[key])
        if (other !== undefined)
            found.push(`${other} and ${file.path} share ${key} key ${file[key]}`)
        else seen.set(file[key], file.path)
    }
    return found
}

describe('factory keys of PG test files', () => {
    const files = pgTestFiles().map(keysOf)

    it('finds the PG test files', () => {
        expect(files.length).toBeGreaterThan(0)
    })

    it('gives every file its own email key', () => {
        expect(duplicates(files, 'email')).toEqual([])
    })

    it('gives every file its own phone prefix', () => {
        expect(duplicates(files, 'phone')).toEqual([])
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
