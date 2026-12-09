import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The own SQL of the support module (pgvector.sql) is the head of the module's migration, word for
// word: template:add writes the same file into the migration it generates, so the two must not
// drift. Only the module's migration installs vector: no other migration mentions the extension.

const migrationsDir = fileURLToPath(new URL('../../../drizzle/migrations/', import.meta.url))
const ownSql = readFileSync(new URL('./pgvector.sql', import.meta.url), 'utf8')
const BREAKPOINT = '--> statement-breakpoint'

const migrations = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
        name: entry.name,
        sql: readFileSync(`${migrationsDir}${entry.name}/migration.sql`, 'utf8'),
    }))

describe('support module own SQL (pgvector)', () => {
    it('ends with CREATE EXTENSION after the DO block', () => {
        const statements = ownSql.trimEnd().split(BREAKPOINT)
        expect(statements).toHaveLength(2)
        expect(statements[0]).toMatch(/^DO \$\$$/m)
        expect(statements[1]?.trim()).toBe('CREATE EXTENSION IF NOT EXISTS vector;')
    })

    it('opens the support module migration, followed by its tables', () => {
        const support = migrations.filter((m) => m.name.endsWith('_support_module'))
        expect(support).toHaveLength(1)
        const sql = support[0]?.sql ?? ''
        expect(sql.startsWith(`${ownSql.trimEnd()}${BREAKPOINT}\n`)).toBe(true)
        expect(sql).toContain('CREATE TABLE "support_knowledge_base"')
    })

    it('is the only migration that installs vector; ai and support tables stay in their module migrations', () => {
        const withExtension = migrations.filter((m) => /EXTENSION/i.test(m.sql)).map((m) => m.name)
        expect(withExtension).toEqual(
            migrations.filter((m) => m.name.endsWith('_support_module')).map((m) => m.name),
        )
        const baseWithModuleTables = migrations
            .filter((m) => !/_(ai|support)_module$/.test(m.name))
            .filter((m) => /"(llm_|support_|chat_role")/.test(m.sql))
            .map((m) => m.name)
        expect(baseWithModuleTables).toEqual([])
    })
})
