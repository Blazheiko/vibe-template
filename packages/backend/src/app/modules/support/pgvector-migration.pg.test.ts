import { randomUUID } from 'node:crypto'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'
import { afterAll, beforeAll, expect, it } from 'vitest'

import { MIGRATIONS_FOLDER, PG_TEST_URL, hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'

// The support module's migration and pgvector (its own SQL: app/modules/support/pgvector.sql at the
// head of the module's migration). The whole migration folder is applied to throwaway databases,
// so a stop shows as db:migrate shows it:
//   1. a server without pgvector (PG_NO_VECTOR_TEST_URL, e.g. stock postgres:16) stops with
//      "has no pgvector extension";
//   2. the pgvector image, the extension not installed, a role that may not install it (owner of
//      the database, not a superuser) stops with the hint to ask the database administrator;
//   3. a superuser, or the same role once the extension is installed, migrates.
// Each database and the role are made here and dropped in afterAll.

const NO_VECTOR_URL = process.env['PG_NO_VECTOR_TEST_URL']
const hasNoVectorPg = NO_VECTOR_URL !== undefined && NO_VECTOR_URL !== ''

const quoteIdent = (name: string): string => `"${name.replaceAll('"', '""')}"`
const uniqueName = (prefix: string): string =>
    `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 12)}`

const withDatabase = (
    serverUrl: string,
    database: string,
    user?: string,
    password?: string,
): string => {
    const url = new URL(serverUrl)
    url.pathname = `/${database}`
    if (user !== undefined) url.username = encodeURIComponent(user)
    if (password !== undefined) url.password = encodeURIComponent(password)
    return url.toString()
}

async function runAdmin(serverUrl: string, statements: string[]): Promise<void> {
    const admin = new pg.Client({ connectionString: serverUrl })
    await admin.connect()
    try {
        for (const statement of statements) await admin.query(statement)
    } finally {
        await admin.end()
    }
}

/** Applies every migration to the database at `url`; resolves to the error it stopped with. */
async function migrateAll(url: string): Promise<pg.DatabaseError | null> {
    const client = new pg.Client({ connectionString: url })
    await client.connect()
    try {
        await migrate(drizzle({ client }), {
            migrationsFolder: MIGRATIONS_FOLDER,
            migrationsTable: '__drizzle_migrations',
            migrationsSchema: 'drizzle',
        })
        return null
    } catch (error: unknown) {
        let current: unknown = error
        while (current instanceof Error) {
            if (current instanceof pg.DatabaseError) return current
            current = current.cause
        }
        throw error
    } finally {
        await client.end()
    }
}

async function hasTable(url: string, table: string): Promise<boolean> {
    const client = new pg.Client({ connectionString: url })
    await client.connect()
    try {
        const result = await client.query(
            `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
            [table],
        )
        return result.rowCount === 1
    } finally {
        await client.end()
    }
}

async function hasVector(url: string): Promise<boolean> {
    const client = new pg.Client({ connectionString: url })
    await client.connect()
    try {
        const result = await client.query(`SELECT 1 FROM pg_extension WHERE extname = 'vector'`)
        return result.rowCount === 1
    } finally {
        await client.end()
    }
}

describeIf(hasPg)('support module migration on the pgvector server', async () => {
    const serverUrl = PG_TEST_URL ?? ''
    const role = uniqueName('vibe_nopriv')
    const password = randomUUID()
    const databases: string[] = []

    const newDatabase = async (owner?: string): Promise<string> => {
        const name = uniqueName('vibe_test_pgv')
        databases.push(name)
        const ownerClause = owner === undefined ? '' : ` OWNER ${quoteIdent(owner)}`
        await runAdmin(serverUrl, [`CREATE DATABASE ${quoteIdent(name)}${ownerClause}`])
        return name
    }

    beforeAll(async () => {
        await runAdmin(serverUrl, [
            `CREATE ROLE ${quoteIdent(role)} LOGIN NOSUPERUSER PASSWORD '${password}'`,
        ])
    })

    afterAll(async () => {
        await runAdmin(serverUrl, [
            ...databases.map((name) => `DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`),
            `DROP ROLE IF EXISTS ${quoteIdent(role)}`,
        ])
    })

    it('case 2: a role that may not install vector stops before the module tables', async () => {
        const database = await newDatabase(role)
        const url = withDatabase(serverUrl, database, role, password)

        const error = await migrateAll(url)

        expect(error?.message).toBe(
            `support module: role "${role}" may not install the vector extension in database "${database}"`,
        )
        expect(error?.hint).toMatch(/Ask the database administrator to run CREATE EXTENSION vector/)
        expect(await hasVector(url)).toBe(false)
        expect(await hasTable(url, 'support_knowledge_base')).toBe(false)
    })

    it('case 3: the same role migrates once the extension is installed', async () => {
        const database = await newDatabase(role)
        await runAdmin(withDatabase(serverUrl, database), ['CREATE EXTENSION vector'])
        const url = withDatabase(serverUrl, database, role, password)

        expect(await migrateAll(url)).toBeNull()
        expect(await hasTable(url, 'support_knowledge_base')).toBe(true)
    })

    it('case 3: a superuser installs the extension and migrates', async () => {
        const database = await newDatabase()
        const url = withDatabase(serverUrl, database)

        expect(await migrateAll(url)).toBeNull()
        expect(await hasVector(url)).toBe(true)
        expect(await hasTable(url, 'support_knowledge_base')).toBe(true)
    })

    it('the shared test database has the extension from the module migration', async () => {
        const database = process.env['PGSQL_DB_NAME'] ?? ''
        expect(database).toMatch(/^vibe_test_[0-9a-f]{12}$/)
        expect(await hasVector(withDatabase(serverUrl, database))).toBe(true)
    })
})

describeIf(hasNoVectorPg)('support module migration on a server without pgvector', async () => {
    const serverUrl = NO_VECTOR_URL ?? ''
    const database = uniqueName('vibe_test_novec')

    beforeAll(async () => {
        await runAdmin(serverUrl, [`CREATE DATABASE ${quoteIdent(database)}`])
    })

    afterAll(async () => {
        await runAdmin(serverUrl, [`DROP DATABASE IF EXISTS ${quoteIdent(database)} WITH (FORCE)`])
    })

    it('case 1: stops with "no pgvector extension" before the module tables', async () => {
        const url = withDatabase(serverUrl, database)

        const error = await migrateAll(url)

        expect(error?.message).toBe(
            'support module: the PostgreSQL server has no pgvector extension (vector is not in pg_available_extensions)',
        )
        expect(error?.hint).toMatch(/POSTGRES_IMAGE=pgvector\/pgvector:pg16/)
        expect(await hasTable(url, 'support_knowledge_base')).toBe(false)
    })
})
