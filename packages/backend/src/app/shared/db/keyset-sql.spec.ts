import { sql } from 'drizzle-orm'
import { PgDialect, bigint, pgTable, timestamp } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'

import { keysetAfter } from './keyset-sql.js'

const events = pgTable('events', {
    id: bigint('id', { mode: 'bigint' }).primaryKey(),
    at: timestamp('at').notNull(),
})
const dialect = new PgDialect()

describe('keysetAfter', () => {
    it('compares the row of the columns with the row of the values, newest first', () => {
        const query = dialect.sqlToQuery(
            keysetAfter(
                [events.at, events.id],
                [sql`${'2026-12-15 10:00:00.123456'}::timestamp`, sql`${'7'}::bigint`],
            ),
        )
        expect(query.sql).toBe('("events"."at", "events"."id") < ($1::timestamp, $2::bigint)')
        expect(query.params).toEqual(['2026-12-15 10:00:00.123456', '7'])
    })

    it('turns the comparison for an ascending list', () => {
        const query = dialect.sqlToQuery(keysetAfter([events.id], [sql`${'7'}::bigint`], 'asc'))
        expect(query.sql).toBe('("events"."id") > ($1::bigint)')
    })

    it('refuses columns without their values', () => {
        expect(() => keysetAfter([events.id], [])).toThrow()
        expect(() => keysetAfter([], [])).toThrow()
    })
})
