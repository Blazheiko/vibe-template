import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'
import { ErrorReason, ErrorReasonValues } from 'shared/errors'

// The code table of documentation/backend/errors.md (and its English twin) lists exactly the
// catalog of shared/src/errors/reasons.ts, in catalog order, each row under its own group.

const PAGES = ['documentation/backend/errors.md', 'documentation/en/backend/errors.md'] as const

const groupOf = new Map<string, string>(
    Object.entries(ErrorReason).flatMap(([group, values]) =>
        Object.values(values).map((value): [string, string] => [value, group]),
    ),
)

const tableRows = (page: string): { reason: string; group: string }[] => {
    const text = readFileSync(
        fileURLToPath(new URL(`../../../../../../${page}`, import.meta.url)),
        'utf8',
    )
    const table = text.slice(text.lastIndexOf('\n## '))
    return [...table.matchAll(/^\|\s*`([a-z0-9_]+)`\s*\|\s*`([A-Za-z]+)`\s*\|/gm)].map((match) => ({
        reason: match[1] ?? '',
        group: match[2] ?? '',
    }))
}

describe.each(PAGES)('%s', (page) => {
    it('lists every catalog reason once, in catalog order', () => {
        expect(tableRows(page).map((row) => row.reason)).toEqual([...ErrorReasonValues])
    })

    it('names the catalog group of each reason', () => {
        for (const row of tableRows(page)) {
            expect(row.group, row.reason).toBe(groupOf.get(row.reason))
        }
    })
})
