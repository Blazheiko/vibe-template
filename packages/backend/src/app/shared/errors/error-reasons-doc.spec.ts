import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'
import { ErrorCodeValues, ErrorReason, ErrorReasonValues } from 'shared/errors'

// The code table of documentation/backend/errors.md (and its English twin) lists exactly the
// catalog of shared/src/errors/reasons.ts, in catalog order, each row under its own group, with a
// status and a code of ErrorCode.

const PAGES = ['documentation/backend/errors.md', 'documentation/en/backend/errors.md'] as const

const groupOf = new Map<string, string>(
    Object.entries(ErrorReason).flatMap(([group, values]) =>
        Object.values(values).map((value): [string, string] => [value, group]),
    ),
)

interface Row {
    reason: string
    group: string
    status: string
    code: string
}

const tableRows = (page: string): Row[] => {
    const text = readFileSync(
        fileURLToPath(new URL(`../../../../../../${page}`, import.meta.url)),
        'utf8',
    )
    const table = text.slice(text.lastIndexOf('\n## '))
    return [
        ...table.matchAll(
            /^\|\s*`([a-z0-9_]+)`\s*\|\s*`([A-Za-z]+)`\s*\|\s*(?:WS )?(\d{3}) `([a-z_]+)`\s*\|/gm,
        ),
    ].map((match) => ({
        reason: match[1] ?? '',
        group: match[2] ?? '',
        status: match[3] ?? '',
        code: match[4] ?? '',
    }))
}

describe.each(PAGES)('%s', (page) => {
    it('lists every catalog reason once, in catalog order', () => {
        expect(tableRows(page).map((row) => row.reason)).toEqual([...ErrorReasonValues])
    })

    it('gives each reason a 4xx/5xx status and a code of ErrorCode', () => {
        for (const row of tableRows(page)) {
            expect(Number(row.status), row.reason).toBeGreaterThanOrEqual(400)
            expect(ErrorCodeValues, row.reason).toContain(row.code)
        }
    })

    it('names the catalog group of each reason', () => {
        for (const row of tableRows(page)) {
            expect(row.group, row.reason).toBe(groupOf.get(row.reason))
        }
    })
})
