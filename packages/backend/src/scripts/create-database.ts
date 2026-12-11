import 'dotenv/config'
import pg from 'pg'

import { resolveDatabaseConfig, toPgSsl } from '../config/database.js'

const { host, port, user, password, database: dbName, ssl } = resolveDatabaseConfig()
const connectionDefaults = { host, port, user, password, ssl: toPgSsl(ssl) }

// Creates the database only. Extensions belong to the migrations of the modules that need them
// (support: pgvector, app/modules/support/pgvector.sql), so db:create works on stock PostgreSQL.
async function createDatabase(): Promise<void> {
    const adminClient = new pg.Client({
        ...connectionDefaults,
        database: 'postgres',
    })
    await adminClient.connect()

    const result = await adminClient.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [dbName])

    if (result.rowCount === 0) {
        await adminClient.query(`CREATE DATABASE "${dbName}"`)
        console.log(`Database "${dbName}" created successfully.`)
    } else {
        console.log(`Database "${dbName}" already exists.`)
    }

    await adminClient.end()
}

createDatabase().catch((err: unknown) => {
    console.error('Failed to create database:', err)
    process.exit(1)
})
