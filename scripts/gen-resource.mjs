// Generates an owner-scoped CRUD feature of the backend, or removes one it generated:
//
//   pnpm gen:resource <kebab-plural> [--singular <kebab>]       (make gen-resource ARGS=…)
//   pnpm gen:resource --remove <kebab-plural> [--singular <kebab>] [--force] [--force-edits]
//
// A feature is the rows of the signed-in user: a table with `title` and `body`, its migration
// (written by drizzle-kit, never by hand), the feature folder app/features/<name>/ (repository,
// transformer, service, controller, routes, index and their tests), the feature folder of
// `shared` (shared/src/features/<name>/: contract.ts, the client descriptor; schemas.ts, the
// request and response schemas), the registration in http-routes.ts and a documentation stub in
// both locales. Every file is Prettier-formatted. The names are refused when any of them is taken,
// or when two of the derived names are the same. Before drizzle-kit writes the migration, the
// schema must have no change without a migration (the drift check), and the migration it writes
// must hold the table of the feature only; otherwise nothing is left behind.
//
// Every generated file and the table block in schema.ts carry a marker with the SHA-256 of what
// the generator wrote; the first line of migration.sql carries the hashes of every file of its
// migration folder. `--remove` plans every deletion and every edit first and changes nothing
// when one of them fails: a file, table or migration edited by hand (unless --force-edits), a
// registration line changed by hand, a file added by hand, a migration a later migration builds
// on (prevIds), or a target already on origin/dev or origin/main (an applied migration is never
// edited; drop the table with a new migration instead) unless --force. A failure while applying
// the plan puts back what it changed.
//
// Documentation: documentation/en/backend/gen-resource.md.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The sidebar place of a generated documentation page: after every hand-written backend page. */
const DOCS_ORDER = 1000
const NAME_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
/** The longest name: its index name `<table>_user_id_id_idx` stays within 63 characters. */
const NAME_MAX_LENGTH = 40

// ---------------------------------------------------------------------------------------------
// Names

/**
 * Names the generated files import or declare themselves, and the globals and words of
 * TypeScript: a feature name whose identifiers equal one of them would not compile.
 */
const RESERVED = new Set([
    ...'Result AppError AppResult UserId EntityId HttpContext SuccessValue ParamsOf NormalizedEmail'.split(
        ' ',
    ),
    ...'DbExecutor InferInsertModel InferSelectModel EntityIdSchema IsoDateTimeSchema Answer'.split(
        ' ',
    ),
    ...'CanonicalErrorResponseSchema WithCanonicalError Contracts'.split(' '),
    ...'type contract contracts db and desc eq inArray users uid hasPg toEntityId toIsoDateTime'.split(
        ' ',
    ),
    ...'badRequest notFound getTypedPayload authenticatedGroup defineAuthenticatedRoute'.split(' '),
    ...'fromResult repository load row describe describeIf it expect vi afterEach afterAll'.split(
        ' ',
    ),
    ...'Object Array Date Promise Map Set String Number Boolean Symbol Error Record Partial Pick'.split(
        ' ',
    ),
    ...'Omit Readonly Function RegExp JSON Math BigInt Brand'.split(' '),
    ...'break case catch class const continue debugger default delete do else enum export'.split(
        ' ',
    ),
    ...'extends false finally for function if import in instanceof new null return super'.split(
        ' ',
    ),
    ...'switch this throw true try typeof var void while with yield let static implements'.split(
        ' ',
    ),
    ...'interface package private protected public await'.split(' '),
])

/** Every identifier the generated code declares, by where it is declared. */
export function identifiersOf(n) {
    const shared = [
        n.One,
        `${n.One}Schema`,
        `${n.One}Response`,
        `${n.One}ResponseSchema`,
        `Delete${n.One}Response`,
        `Delete${n.One}ResponseSchema`,
        `Get${n.Many}Response`,
        `Get${n.Many}ResponseSchema`,
        `Create${n.One}Input`,
        `Create${n.One}InputSchema`,
        `Update${n.One}Input`,
        `Update${n.One}InputSchema`,
        n.contracts,
    ]
    const backend = [
        n.tableConst,
        n.idBrand,
        `${n.One}Row`,
        `${n.One}Insert`,
        `${n.One}Update`,
        `I${n.One}Repository`,
        `${n.one}NotFound`,
        `${constName(n)}_LIST_LIMIT`,
        n.routes,
        n.repository,
        n.transformer,
        n.service,
        n.controller,
    ]
    return { shared, backend }
}

const pascal = (kebab) =>
    kebab
        .split('-')
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join('')
const camel = (kebab) => {
    const p = pascal(kebab)
    return p[0].toLowerCase() + p.slice(1)
}
const snake = (kebab) => kebab.replaceAll('-', '_')
const words = (kebab) => kebab.replaceAll('-', ' ')
const capitalized = (text) => text[0].toUpperCase() + text.slice(1)

/** The singular of the last word of a kebab name, by the common English endings. */
export function singularOf(kebab) {
    const parts = kebab.split('-')
    const last = parts.pop()
    let one = last
    if (/[^aeiou]ies$/.test(last)) one = `${last.slice(0, -3)}y`
    else if (/(ss|x|ch|sh|[^aeiou]us)es$/.test(last)) one = last.slice(0, -2)
    else if (/[^s]s$/.test(last)) one = last.slice(0, -1)
    return [...parts, one].join('-')
}

/**
 * Every name the feature uses, from its kebab plural (`demo-items`): the folder, the URL prefix,
 * the table, the brand, the exports.
 */
export function namesOf(plural, singularOverride) {
    if (!NAME_PATTERN.test(plural)) {
        throw new Error(
            `"${plural}" is not a kebab-case name: lowercase letters and digits, words joined by "-"`,
        )
    }
    if (plural.length > NAME_MAX_LENGTH) {
        throw new Error(`"${plural}" is longer than ${String(NAME_MAX_LENGTH)} characters`)
    }
    const singular = singularOverride ?? singularOf(plural)
    if (!NAME_PATTERN.test(singular)) {
        throw new Error(`--singular "${singular}" is not a kebab-case name`)
    }
    if (singular === plural) {
        throw new Error(
            `"${plural}": the singular is the same word; name the resource in the plural or pass --singular <name>`,
        )
    }
    const One = pascal(singular)
    const Many = pascal(plural)
    const names = {
        plural, // demo-items: the feature folders, URL prefix
        singular, // demo-item: file names of the layers
        table: snake(plural), // demo_items
        tableConst: camel(plural), // demoItems
        One, // DemoItem
        Many, // DemoItems
        one: camel(singular), // demoItem
        idBrand: `${One}Id`, // DemoItemId
        idParam: `${camel(singular)}Id`, // demoItemId
        contracts: `${camel(singular)}Contracts`, // demoItemContracts
        routes: `${camel(singular)}Routes`, // demoItemRoutes
        repository: `${camel(singular)}Repository`,
        transformer: `${camel(singular)}Transformer`,
        service: `${camel(singular)}Service`,
        controller: `${One}Controller`,
        oneWords: words(singular), // demo item
        manyWords: words(plural), // demo items
        title: capitalized(words(plural)), // Demo items
        migration: `create_${snake(plural)}`,
        marker: `Generated by pnpm gen:resource ${plural}`,
    }
    if (One === Many) {
        throw new Error(
            `"${plural}" and its singular "${singular}" give the same identifier ${One}: ` +
                'the list and the one-row names would be the same; pass another --singular',
        )
    }
    const { shared, backend } = identifiersOf(names)
    const all = [...shared, ...backend, names.one, Many, names.idParam]
    const taken = all.filter((id) => RESERVED.has(id))
    if (taken.length > 0) {
        throw new Error(
            `"${plural}" gives names the generated code already uses: ${taken.join(', ')}; ` +
                'pick another name (or --singular)',
        )
    }
    const repeated = [
        ...duplicates(all),
        ...duplicates(renderFiles(names).map((file) => file.path)),
        ...duplicates(Object.values(dbNamesOf(names))),
    ]
    if (repeated.length > 0) {
        throw new Error(
            `"${plural}" (singular "${singular}") derives the same name twice: ${repeated.join(', ')}; ` +
                'pick another name (or --singular)',
        )
    }
    return names
}

const duplicates = (list) => [...new Set(list.filter((item, i) => list.indexOf(item) !== i))]

/** The names the feature takes in PostgreSQL: its table, sequence, index and constraints. */
export const dbNamesOf = (n) => ({
    table: n.table,
    sequence: `${n.table}_id_seq`,
    primaryKey: `${n.table}_pkey`,
    index: `${n.table}_user_id_id_idx`,
    foreignKey: `${n.table}_user_id_users_id_fkey`,
})

/** True when `text` carries the generator's marker for exactly this feature. */
export const hasMarker = (text, n) => new RegExp(`${escape(n.marker)}(?![\\w-])`).test(text)

// ---------------------------------------------------------------------------------------------
// Content hashes: what the generator wrote, so --remove can tell a hand edit

/** The hash in a marker: `sha256:` and the first 16 hex digits of the SHA-256. */
const HASH = /sha256:[0-9a-f]{16}/
const UNSEALED = `sha256:${'0'.repeat(16)}`

/** The SHA-256 of `text` with the hash of its marker left out. */
const contentHash = (text) =>
    createHash('sha256').update(text.replace(HASH, 'sha256:')).digest('hex').slice(0, 16)

/** `text` with the hash of its marker set to the hash of its content. */
export const seal = (text) => text.replace(HASH, `sha256:${contentHash(text)}`)

/** 'sealed' when the content is what the generator wrote, 'changed', or 'unsealed' (no hash). */
export function sealState(text) {
    const found = text.match(HASH)
    if (found === null) return 'unsealed'
    return found[0] === `sha256:${contentHash(text)}` ? 'sealed' : 'changed'
}

// ---------------------------------------------------------------------------------------------
// Paths

const BACKEND = 'packages/backend/src'
const SHARED = 'packages/shared/src'

export const pathsOf = (n) => ({
    feature: `${BACKEND}/app/features/${n.plural}`,
    // The feature folder of shared: imported as shared/features/<name>/contract and …/schemas
    // (the `./features/*/…` exports of packages/shared/package.json), with no index to edit.
    sharedFeature: `${SHARED}/features/${n.plural}`,
    contract: `${SHARED}/features/${n.plural}/contract.ts`,
    schemas: `${SHARED}/features/${n.plural}/schemas.ts`,
    docsUk: `documentation/backend/${n.plural}.md`,
    docsEn: `documentation/en/backend/${n.plural}.md`,
    migrations: `${BACKEND}/drizzle/migrations`,
    ids: `${BACKEND}/database/ids.ts`,
    schema: `${BACKEND}/database/schema.ts`,
    httpRoutes: `${BACKEND}/app/routes/http-routes.ts`,
})

// ---------------------------------------------------------------------------------------------
// New files

/** The files of a feature, by path from the repository root. */
export function renderFiles(n) {
    const p = pathsOf(n)
    const f = (name) => `${p.feature}/${name}`
    return [
        [f(`${n.singular}-repository.ts`), repositoryTs(n)],
        [f(`${n.singular}-repository.pg.test.ts`), repositoryPgTestTs(n)],
        [f(`${n.singular}-transformer.ts`), transformerTs(n)],
        [f(`${n.singular}-transformer.spec.ts`), transformerSpecTs(n)],
        [f(`${n.singular}-service.ts`), serviceTs(n)],
        [f(`${n.singular}-service.spec.ts`), serviceSpecTs(n)],
        [f(`${n.singular}-controller.ts`), controllerTs(n)],
        [f('routes.ts'), routesTs(n)],
        [f('index.ts'), indexTs(n)],
        [p.contract, contractTs(n)],
        [p.schemas, schemasTs(n)],
        [p.docsUk, docsUk(n)],
        [p.docsEn, docsEn(n)],
    ].map(([path, content]) => ({ path, content: withMarker(path, content, n) }))
}

/**
 * The marker `--remove` looks for: the first line of a TypeScript file, a comment after the
 * frontmatter of a page. Only files that carry it are ever removed. Its hash is a placeholder
 * until generate() seals the formatted file.
 */
function withMarker(path, content, n) {
    if (!path.endsWith('.md')) return `// ${n.marker} (${UNSEALED}).\n${content}`
    const end = content.indexOf('\n---\n', 4) + 5
    return `${content.slice(0, end)}\n<!-- ${n.marker} (${UNSEALED}) -->\n${content.slice(end)}`
}

const repositoryTs = (n) => `import { and, desc, eq } from 'drizzle-orm'
import type { InferInsertModel, InferSelectModel } from 'drizzle-orm'

import { db } from '#database/db.js'
import { ${n.tableConst} } from '#database/schema.js'
import type { DbExecutor } from '#app/repositories/transaction.js'
import type { ${n.idBrand}, UserId } from '#app/domain/ids.js'

/** The most rows one list returns. */
export const ${constName(n)}_LIST_LIMIT = 100

export type ${n.One}Row = InferSelectModel<typeof ${n.tableConst}>
export type ${n.One}Insert = InferInsertModel<typeof ${n.tableConst}>
export type ${n.One}Update = Partial<Pick<${n.One}Insert, 'title' | 'body'>>

// Every query names the owner: a row of another user is never read, changed or deleted.
export interface I${n.One}Repository {
    create(data: ${n.One}Insert, executor?: DbExecutor): Promise<${n.One}Row>
    findForUser(userId: UserId, id: ${n.idBrand}): Promise<${n.One}Row | undefined>
    /** The newest ${constName(n)}_LIST_LIMIT rows of the user, newest first. */
    listForUser(userId: UserId): Promise<${n.One}Row[]>
    update(
        userId: UserId,
        id: ${n.idBrand},
        data: ${n.One}Update,
        executor?: DbExecutor,
    ): Promise<${n.One}Row | undefined>
    delete(userId: UserId, id: ${n.idBrand}): Promise<boolean>
}

export const ${n.repository}: I${n.One}Repository = {
    async create(data, executor = db) {
        const [created] = await executor.insert(${n.tableConst}).values(data).returning()
        if (created === undefined) throw new Error('${n.One} was not inserted')
        return created
    },

    async findForUser(userId, id) {
        const [row] = await db
            .select()
            .from(${n.tableConst})
            .where(and(eq(${n.tableConst}.id, id), eq(${n.tableConst}.userId, userId)))
            .limit(1)
        return row
    },

    async listForUser(userId) {
        return await db
            .select()
            .from(${n.tableConst})
            .where(eq(${n.tableConst}.userId, userId))
            .orderBy(desc(${n.tableConst}.id))
            .limit(${constName(n)}_LIST_LIMIT)
    },

    async update(userId, id, data, executor = db) {
        const [updated] = await executor
            .update(${n.tableConst})
            .set(data)
            .where(and(eq(${n.tableConst}.id, id), eq(${n.tableConst}.userId, userId)))
            .returning()
        return updated
    },

    async delete(userId, id) {
        const deleted = await db
            .delete(${n.tableConst})
            .where(and(eq(${n.tableConst}.id, id), eq(${n.tableConst}.userId, userId)))
            .returning({ id: ${n.tableConst}.id })
        return deleted.length > 0
    },
}
`

/** DEMO_ITEM: the prefix of the constants of a feature. */
function constName(n) {
    return snake(n.singular).toUpperCase()
}

const repositoryPgTestTs = (n) => `import { inArray } from 'drizzle-orm'
import { afterAll, expect, it, vi } from 'vitest'

import type { NormalizedEmail } from '#app/domain/email.js'
import type { UserId } from '#app/domain/ids.js'
import { describeIf } from '../../../test-support/describe-if.js'
import { hasPg } from '../../../test-support/pg-test-db.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// The ${n.manyWords} repository on a real PostgreSQL with the migrations applied: each query
// reaches the rows of their owner only.
describeIf(hasPg)('${n.oneWords} repository on PostgreSQL', async () => {
    const { db, pool } = await import('#database/db.js')
    const { users } = await import('#database/schema.js')
    const { ${n.repository} } = await import('./${n.singular}-repository.js')

    const created: UserId[] = []
    const newUser = async (): Promise<UserId> => {
        const [row] = await db
            .insert(users)
            .values({
                name: '${n.plural}-test',
                email: \`\${crypto.randomUUID()}@example.test\` as NormalizedEmail,
            })
            .returning({ id: users.id })
        if (row === undefined) throw new Error('user not inserted')
        created.push(row.id)
        return row.id
    }

    afterAll(async () => {
        // The rows go with their users (ON DELETE CASCADE).
        if (created.length > 0) await db.delete(users).where(inArray(users.id, created))
        await pool.end()
    })

    it('creates, lists newest first, updates and deletes the rows of the owner', async () => {
        const owner = await newUser()
        const first = await ${n.repository}.create({ userId: owner, title: 'First', body: null })
        const second = await ${n.repository}.create({ userId: owner, title: 'Second', body: 'Text' })

        expect((await ${n.repository}.listForUser(owner)).map((row) => row.id)).toEqual([
            second.id,
            first.id,
        ])

        const updated = await ${n.repository}.update(owner, first.id, { title: 'Renamed' })
        expect(updated?.title).toBe('Renamed')
        expect(updated?.body).toBeNull()

        expect(await ${n.repository}.delete(owner, first.id)).toBe(true)
        expect(await ${n.repository}.findForUser(owner, first.id)).toBeUndefined()
        expect(await ${n.repository}.delete(owner, first.id)).toBe(false)
    })

    it('never reads, changes or deletes a row of another user', async () => {
        const owner = await newUser()
        const stranger = await newUser()
        const row = await ${n.repository}.create({ userId: owner, title: 'Mine', body: null })

        expect(await ${n.repository}.listForUser(stranger)).toEqual([])
        expect(await ${n.repository}.findForUser(stranger, row.id)).toBeUndefined()
        expect(await ${n.repository}.update(stranger, row.id, { title: 'Theirs' })).toBeUndefined()
        expect(await ${n.repository}.delete(stranger, row.id)).toBe(false)
        expect((await ${n.repository}.findForUser(owner, row.id))?.title).toBe('Mine')
    })
})
`

const transformerTs = (n) => `import { toIsoDateTime } from 'shared/brand'
import type { ${n.One} } from 'shared/features/${n.plural}/schemas'

import { toEntityId } from '#app/domain/ids.js'
import type { ${n.One}Row } from './${n.singular}-repository.js'

// The wire form of a row. Every field the client gets is named here: a new column of the table
// stays on the server until it is added below (and to ${n.One}Schema in shared).
export const ${n.transformer} = {
    serialize(row: ${n.One}Row): ${n.One} {
        return {
            id: toEntityId(row.id),
            title: row.title,
            body: row.body,
            createdAt: toIsoDateTime(row.createdAt),
            updatedAt: toIsoDateTime(row.updatedAt),
        }
    },

    serializeArray(rows: readonly ${n.One}Row[]): ${n.One}[] {
        return rows.map((row) => ${n.transformer}.serialize(row))
    },
}
`

const transformerSpecTs = (n) => `import { describe, expect, it } from 'vitest'

import type { ${n.idBrand} } from '#app/domain/ids.js'
import { uid } from '../../../test-support/ids.js'
import type { ${n.One}Row } from './${n.singular}-repository.js'
import { ${n.transformer} } from './${n.singular}-transformer.js'

const row: ${n.One}Row = {
    id: 5n as ${n.idBrand},
    userId: uid(7),
    title: 'Title',
    body: null,
    createdAt: new Date('2026-10-25T10:00:00.000Z'),
    updatedAt: new Date('2026-10-25T10:01:00.000Z'),
}

describe('${n.transformer}', () => {
    it('sends the id as a string and the dates as ISO strings', () => {
        expect(${n.transformer}.serialize(row)).toEqual({
            id: '5',
            title: 'Title',
            body: null,
            createdAt: '2026-10-25T10:00:00.000Z',
            updatedAt: '2026-10-25T10:01:00.000Z',
        })
    })

    it('sends only the fields it names: the owner and a new column stay on the server', () => {
        const withNewColumn = { ...row, secret: 'server only' }
        const sent = ${n.transformer}.serialize(withNewColumn)
        expect(sent).not.toHaveProperty('userId')
        expect(sent).not.toHaveProperty('secret')
        expect(${n.transformer}.serializeArray([row, row])).toHaveLength(2)
    })
})
`

const serviceTs = (n) => `import { Result } from 'better-result'
import type { EntityId } from 'shared/brand'
import type {
    Create${n.One}Input,
    ${n.One},
    Update${n.One}Input,
} from 'shared/features/${n.plural}/schemas'

import { toEntityId, type ${n.idBrand}, type UserId } from '#app/domain/ids.js'
import { badRequest, notFound, type AppError, type AppResult } from '#app/services/shared/errors.js'
import { ${n.repository}, type ${n.One}Update } from './${n.singular}-repository.js'
import { ${n.transformer} } from './${n.singular}-transformer.js'

/** The answer for an id that names no ${n.oneWords} of the user, theirs or nobody's alike. */
export const ${n.one}NotFound = (): AppError => notFound('${n.One}', '${capitalized(n.oneWords)} not found')

// The ${n.manyWords} of the signed-in user. Expected outcomes are results; a database failure
// throws and the route answers 500 (ADR 0004).
export const ${n.service} = {
    async list(userId: UserId): Promise<AppResult<{ items: ${n.One}[] }>> {
        const rows = await ${n.repository}.listForUser(userId)
        return Result.ok({ items: ${n.transformer}.serializeArray(rows) })
    },

    async get(userId: UserId, id: ${n.idBrand}): Promise<AppResult<{ item: ${n.One} }>> {
        const row = await ${n.repository}.findForUser(userId, id)
        if (row === undefined) return Result.err(${n.one}NotFound())
        return Result.ok({ item: ${n.transformer}.serialize(row) })
    },

    async create(userId: UserId, input: Create${n.One}Input): Promise<AppResult<{ item: ${n.One} }>> {
        const row = await ${n.repository}.create({
            userId,
            title: input.title,
            body: input.body ?? null,
        })
        return Result.ok({ item: ${n.transformer}.serialize(row) })
    },

    /** Changes the fields the input names; an input that names none is a bad request. */
    async update(
        userId: UserId,
        id: ${n.idBrand},
        input: Update${n.One}Input,
    ): Promise<AppResult<{ item: ${n.One} }>> {
        const data: ${n.One}Update = {}
        if (input.title !== undefined) data.title = input.title
        if (input.body !== undefined) data.body = input.body
        if (Object.keys(data).length === 0) {
            return Result.err(badRequest('Nothing to update', 'nothing_to_update'))
        }
        const row = await ${n.repository}.update(userId, id, data)
        if (row === undefined) return Result.err(${n.one}NotFound())
        return Result.ok({ item: ${n.transformer}.serialize(row) })
    },

    /** Answers the id of the deleted row. */
    async remove(userId: UserId, id: ${n.idBrand}): Promise<AppResult<{ id: EntityId }>> {
        const deleted = await ${n.repository}.delete(userId, id)
        return deleted ? Result.ok({ id: toEntityId(id) }) : Result.err(${n.one}NotFound())
    },
}
`

const serviceSpecTs = (n) => `import { Result } from 'better-result'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ${n.idBrand} } from '#app/domain/ids.js'
import { uid } from '../../../test-support/ids.js'

const repository = {
    create: vi.fn(),
    findForUser: vi.fn(),
    listForUser: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
}
vi.mock('./${n.singular}-repository.js', () => ({ ${n.repository}: repository }))

const load = async () => (await import('./${n.singular}-service.js')).${n.service}

const USER = uid(7)
const ID = 5n as ${n.idBrand}
const row = {
    id: ID,
    userId: USER,
    title: 'Title',
    body: null,
    createdAt: new Date('2026-10-25T10:00:00.000Z'),
    updatedAt: new Date('2026-10-25T10:00:00.000Z'),
}

afterEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
})

describe('${n.service}', () => {
    it('lists the rows of the user as the wire form', async () => {
        repository.listForUser.mockResolvedValue([row])
        const result = await (await load()).list(USER)

        expect(repository.listForUser).toHaveBeenCalledWith(USER)
        expect(Result.isOk(result) ? result.value.items.map((item) => item.id) : result).toEqual([
            '5',
        ])
    })

    it('creates a row of the user, an absent body stored as null', async () => {
        repository.create.mockResolvedValue(row)
        const result = await (await load()).create(USER, { title: 'Title' })

        expect(repository.create).toHaveBeenCalledWith({ userId: USER, title: 'Title', body: null })
        expect(Result.isOk(result) ? result.value.item.title : result).toBe('Title')
    })

    it('answers not found for a row the user does not have', async () => {
        repository.findForUser.mockResolvedValue(undefined)
        repository.update.mockResolvedValue(undefined)
        repository.delete.mockResolvedValue(false)
        const service = await load()

        const got = await service.get(USER, ID)
        const updated = await service.update(USER, ID, { title: 'New' })
        const removed = await service.remove(USER, ID)
        expect(Result.isError(got) ? got.error._tag : got).toBe('NotFound')
        expect(Result.isError(updated) ? updated.error._tag : updated).toBe('NotFound')
        expect(Result.isError(removed) ? removed.error._tag : removed).toBe('NotFound')
    })

    it('refuses an update that names no field, without a query', async () => {
        const result = await (await load()).update(USER, ID, {})

        expect(Result.isError(result) ? result.error._tag : result).toBe('BadRequest')
        expect(repository.update).not.toHaveBeenCalled()
    })

    it('updates only the fields the input names', async () => {
        repository.update.mockResolvedValue({ ...row, body: 'Text' })
        const result = await (await load()).update(USER, ID, { body: 'Text' })

        expect(repository.update).toHaveBeenCalledWith(USER, ID, { body: 'Text' })
        expect(Result.isOk(result) ? result.value.item.body : result).toBe('Text')
    })

    it('deletes a row of the user and answers its id', async () => {
        repository.delete.mockResolvedValue(true)
        const result = await (await load()).remove(USER, ID)

        expect(repository.delete).toHaveBeenCalledWith(USER, ID)
        expect(Result.isOk(result) ? result.value.id : result).toBe('5')
    })

    it('lets a database failure reject instead of answering a result', async () => {
        repository.listForUser.mockRejectedValue(new Error('connection lost'))
        await expect((await load()).list(USER)).rejects.toThrow('connection lost')
    })
})
`

const controllerTs = (n) => `import { Result } from 'better-result'
import type { ${n.contracts} } from 'shared/features/${n.plural}/contract'
import type {
    Create${n.One}Input,
    Delete${n.One}Response,
    Get${n.Many}Response,
    ${n.One}Response,
    Update${n.One}Input,
} from 'shared/features/${n.plural}/schemas'

import type { HttpContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import type { ParamsOf } from '#app/routing/contract-types.js'
import type { SuccessValue } from '#app/routing/contract-route.js'
import { ${n.idBrand}, type UserId } from '#app/domain/ids.js'
import type { AppResult } from '#app/services/shared/errors.js'
import { ${n.service}, ${n.one}NotFound } from './${n.singular}-service.js'

// The ${n.manyWords} of the signed-in user. The handlers belong to an authenticated group: each
// gets the user id and answers an AppResult the route turns into the body. A path id that is not
// a row id is answered like a row of another user.

type Answer<TResponse> = Promise<AppResult<SuccessValue<TResponse>>>
type Contracts = typeof ${n.contracts}

export default {
    list: (_context: HttpContext, userId: UserId): Answer<Get${n.Many}Response> =>
        ${n.service}.list(userId),

    get: async (
        context: HttpContext<unknown, null, ParamsOf<Contracts['get']>>,
        userId: UserId,
    ): Answer<${n.One}Response> => {
        const id = ${n.idBrand}.parse(context.httpData.params.${n.idParam})
        if (id === null) return Result.err(${n.one}NotFound())
        return ${n.service}.get(userId, id)
    },

    create: (
        context: HttpContext<Create${n.One}Input>,
        userId: UserId,
    ): Answer<${n.One}Response> => ${n.service}.create(userId, getTypedPayload(context)),

    update: async (
        context: HttpContext<Update${n.One}Input, null, ParamsOf<Contracts['update']>>,
        userId: UserId,
    ): Answer<${n.One}Response> => {
        const id = ${n.idBrand}.parse(context.httpData.params.${n.idParam})
        if (id === null) return Result.err(${n.one}NotFound())
        return ${n.service}.update(userId, id, getTypedPayload(context))
    },

    remove: async (
        context: HttpContext<unknown, null, ParamsOf<Contracts['remove']>>,
        userId: UserId,
    ): Answer<Delete${n.One}Response> => {
        const id = ${n.idBrand}.parse(context.httpData.params.${n.idParam})
        if (id === null) return Result.err(${n.one}NotFound())
        return ${n.service}.remove(userId, id)
    },
}
`

const routesTs = (
    n,
) => `import { ${n.contracts} as contracts } from 'shared/features/${n.plural}/contract'
import {
    Create${n.One}InputSchema,
    Delete${n.One}ResponseSchema,
    Get${n.Many}ResponseSchema,
    ${n.One}ResponseSchema,
    Update${n.One}InputSchema,
} from 'shared/features/${n.plural}/schemas'

import {
    authenticatedGroup,
    defineAuthenticatedRoute,
    fromResult,
} from '#app/routing/contract-route.js'
import ${n.controller} from './${n.singular}-controller.js'

// The ${n.manyWords} of the signed-in user: each route names its contract and its schemas here
// (docs/adr/0005-route-contracts.md, "Схеми біля маршруту").
export const ${n.routes} = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: contracts.list,
            schemas: { response: Get${n.Many}ResponseSchema },
            handler: fromResult(${n.controller}.list),
            description: 'The ${n.manyWords} of the current user, newest first',
        }),
        defineAuthenticatedRoute({
            contract: contracts.create,
            schemas: { body: Create${n.One}InputSchema, response: ${n.One}ResponseSchema },
            handler: fromResult(${n.controller}.create),
            description: 'Create a ${n.oneWords}',
        }),
        defineAuthenticatedRoute({
            contract: contracts.get,
            schemas: { response: ${n.One}ResponseSchema },
            handler: fromResult(${n.controller}.get),
            description: 'One ${n.oneWords} of the current user',
        }),
        defineAuthenticatedRoute({
            contract: contracts.update,
            schemas: { body: Update${n.One}InputSchema, response: ${n.One}ResponseSchema },
            handler: fromResult(${n.controller}.update),
            description: 'Change the fields of a ${n.oneWords} the body names',
        }),
        defineAuthenticatedRoute({
            contract: contracts.remove,
            schemas: { response: Delete${n.One}ResponseSchema },
            handler: fromResult(${n.controller}.remove),
            description: 'Delete a ${n.oneWords}',
        }),
    ],
    description: '${n.title} routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: '${n.plural}',
})
`

const indexTs = (
    n,
) => `// ${n.title}: the public surface of the feature for the other features. The routes reach
// http-routes.ts through routes.ts (layering.spec.ts).

export { ${n.service} } from './${n.singular}-service.js'
`

const contractTs = (n) => `import { contract } from '../../contracts/core.js'
import type {
    Create${n.One}InputSchema,
    Delete${n.One}Response,
    Get${n.Many}Response,
    ${n.One}Response,
    Update${n.One}InputSchema,
} from './schemas.js'

// The client descriptor of the routes: the browser imports it, so the schemas are imported as
// types only (check-bundle-graph keeps ArkType out of the bundle).
export const ${n.contracts} = {
    list: contract<undefined, undefined, Get${n.Many}Response>()('get', '/${n.plural}'),
    create: contract<typeof Create${n.One}InputSchema.inferIn, undefined, ${n.One}Response>()(
        'post',
        '/${n.plural}',
    ),
    get: contract<undefined, undefined, ${n.One}Response>()('get', '/${n.plural}/:${n.idParam}'),
    update: contract<typeof Update${n.One}InputSchema.inferIn, undefined, ${n.One}Response>()(
        'patch',
        '/${n.plural}/:${n.idParam}',
    ),
    remove: contract<undefined, undefined, Delete${n.One}Response>()(
        'delete',
        '/${n.plural}/:${n.idParam}',
    ),
} as const
`

const schemasTs = (n) => `import { type } from '@arktype/type'

import { EntityIdSchema } from '../../brands/ids.js'
import { IsoDateTimeSchema } from '../../brands/wire.js'
import {
    CanonicalErrorResponseSchema,
    type WithCanonicalError,
} from '../../responses/error-response.js'

// The request and response schemas of the feature: the server validates with them (routes.ts),
// the browser imports only their types (contract.ts).

// The bounds are the columns of \`${n.table}\`: title varchar(200), body text (bounded here).
export const Create${n.One}InputSchema = type({
    title: '1 <= string <= 200',
    'body?': 'string <= 5000',
    '+': 'reject',
})
export type Create${n.One}Input = typeof Create${n.One}InputSchema.infer

// PATCH: only the fields it names change; \`body: null\` clears the body.
export const Update${n.One}InputSchema = type({
    'title?': '1 <= string <= 200',
    'body?': 'string <= 5000 | null',
    '+': 'reject',
})
export type Update${n.One}Input = typeof Update${n.One}InputSchema.infer

/** One ${n.oneWords} as the client gets it: every field is listed (an allow-list). */
export const ${n.One}Schema = type({
    id: EntityIdSchema,
    title: 'string',
    body: 'string | null',
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
})
export type ${n.One} = typeof ${n.One}Schema.infer

/** The newest ${n.manyWords} of the user, newest first. */
export const Get${n.Many}ResponseSchema = type.or(
    { status: "'success'", items: ${n.One}Schema.array() },
    CanonicalErrorResponseSchema,
)
export type Get${n.Many}Response = WithCanonicalError<typeof Get${n.Many}ResponseSchema.infer>

/** One ${n.oneWords}: the answer of GET, POST and PATCH. */
export const ${n.One}ResponseSchema = type.or(
    { status: "'success'", item: ${n.One}Schema },
    CanonicalErrorResponseSchema,
)
export type ${n.One}Response = WithCanonicalError<typeof ${n.One}ResponseSchema.infer>

/** The id of the deleted ${n.oneWords}. */
export const Delete${n.One}ResponseSchema = type.or(
    { status: "'success'", id: EntityIdSchema },
    CanonicalErrorResponseSchema,
)
export type Delete${n.One}Response = WithCanonicalError<typeof Delete${n.One}ResponseSchema.infer>
`

const routeTable = (n, header) => `| ${header.join(' | ')} |
| --- | --- | --- |
| \`GET\` | \`/api/${n.plural}\` | ${n.lines[0]} |
| \`POST\` | \`/api/${n.plural}\` | ${n.lines[1]} |
| \`GET\` | \`/api/${n.plural}/:${n.idParam}\` | ${n.lines[2]} |
| \`PATCH\` | \`/api/${n.plural}/:${n.idParam}\` | ${n.lines[3]} |
| \`DELETE\` | \`/api/${n.plural}/:${n.idParam}\` | ${n.lines[4]} |
`

const docsUk = (n) => `---
sidebar:
    group: backend
    order: ${String(DOCS_ORDER)}
---

# ${n.title}

::: warning Заготовка
Сторінку створив \`pnpm gen:resource ${n.plural}\` ([генератор ресурсу](/backend/gen-resource)). Опишіть, навіщо цей ресурс і що в ньому змінено після генерації, і приберіть це попередження.
:::

Записи \`${n.plural}\` належать користувачеві, який увійшов: кожен запит бачить і змінює лише його рядки, а рядок іншого користувача відповідає \`404\`, як і неіснуючий. Маршрути — у групі з \`session_web\`, \`csrf_guard\` і \`auth_guard\`. Створення поки не має обмеження частоти й ліміту записів на користувача.

${routeTable({ ...n, lines: ['Найновіші 100 записів, від нових до старих', 'Створює запис: `title` (1–200 символів), `body` (до 5000)', 'Один запис', 'Змінює поля, названі в тілі; `body: null` очищує текст', 'Видаляє запис'] }, ['Метод', 'Шлях', 'Що робить'])}
Таблиця \`${n.table}\` (міграція \`*_${n.migration}\`): \`id\`, \`user_id\` (видаляється разом із користувачем), \`title\`, \`body\`, \`created_at\`, \`updated_at\`.

Код: фіча \`packages/backend/src/app/features/${n.plural}/\`, контракт і схеми — \`packages/shared/src/features/${n.plural}/\` (\`contract.ts\`, \`schemas.ts\`).
`

const docsEn = (n) => `---
sidebar:
    group: backend
    order: ${String(DOCS_ORDER)}
---

# ${n.title}

::: warning Stub
This page was written by \`pnpm gen:resource ${n.plural}\` (the [resource generator](/en/backend/gen-resource)). Describe what the resource is for and what changed after it was generated, then remove this warning.
:::

The \`${n.plural}\` rows belong to the signed-in user: each request sees and changes only that user's rows, and a row of another user answers \`404\`, like one that does not exist. The routes are in a group with \`session_web\`, \`csrf_guard\` and \`auth_guard\`. Create has no rate limit and no cap on the rows of a user yet.

${routeTable({ ...n, lines: ['The newest 100 rows, newest first', 'Creates a row: `title` (1–200 characters), `body` (up to 5000)', 'One row', 'Changes the fields the body names; `body: null` clears the text', 'Deletes the row'] }, ['Method', 'Path', 'What it does'])}
Table \`${n.table}\` (migration \`*_${n.migration}\`): \`id\`, \`user_id\` (deleted with the user), \`title\`, \`body\`, \`created_at\`, \`updated_at\`.

Code: the feature \`packages/backend/src/app/features/${n.plural}/\`, the contract and the schemas \`packages/shared/src/features/${n.plural}/\` (\`contract.ts\`, \`schemas.ts\`).
`

// ---------------------------------------------------------------------------------------------
// Edits of the files the feature is registered in: each adds its lines and takes them back out.

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Inserts `lines` after the last line that matches `anchor`. */
function insertAfterLast(text, anchor, lines, what) {
    const all = text.split('\n')
    let at = -1
    all.forEach((line, index) => {
        if (anchor.test(line)) at = index
    })
    if (at === -1) throw new Error(`cannot find where to add ${what}`)
    all.splice(at + 1, 0, ...lines)
    return all.join('\n')
}

/** Inserts `lines` before the first line that matches `anchor`. */
function insertBefore(text, anchor, lines, what) {
    const all = text.split('\n')
    const at = all.findIndex((line) => anchor.test(line))
    if (at === -1) throw new Error(`cannot find where to add ${what}`)
    all.splice(at, 0, ...lines)
    return all.join('\n')
}

/**
 * The table block in schema.ts the generator wrote: its marker (with or without a hash) and
 * comment, the pgTable call up to its closing line.
 */
const tableBlock = (n) =>
    new RegExp(
        `\\n// ${escape(n.marker)}(?: \\(sha256:[0-9a-f]{16}\\))?\\.\\n(?:// [^\\n]*\\n)*export const ${escape(n.tableConst)} = pgTable\\(\\n[\\s\\S]*?\\n\\)\\n`,
    )

/**
 * The files the feature is registered in: `add` puts its lines in; `removals` are the patterns of
 * those lines, each expected at most once (the table block of schema.ts is handled on its own).
 */
export function edits(n) {
    const p = pathsOf(n)
    return [
        {
            path: p.ids,
            add: (text) =>
                insertAfterLast(
                    text,
                    /^export type \w+ = RowIdOf<typeof \w+>$/,
                    [
                        `export const ${n.idBrand} = defineRowId('${n.idBrand}')`,
                        `export type ${n.idBrand} = RowIdOf<typeof ${n.idBrand}>`,
                    ],
                    'the row id (database/ids.ts)',
                ),
            removals: [
                new RegExp(
                    `^export const ${n.idBrand} = defineRowId\\('${n.idBrand}'\\)\\nexport type ${n.idBrand} = RowIdOf<typeof ${n.idBrand}>\\n`,
                    'gm',
                ),
            ],
        },
        {
            path: p.schema,
            add: (text) => {
                const withImport = text.replace(
                    /^import type \{\n([\s\S]*?)\} from '\.\/ids\.js'$/m,
                    (_all, names) => {
                        const list = names
                            .split('\n')
                            .map((line) => line.trim().replace(/,$/, ''))
                            .filter((name) => name !== '')
                        list.push(n.idBrand)
                        list.sort()
                        return `import type {\n${list.map((name) => `    ${name},`).join('\n')}\n} from './ids.js'`
                    },
                )
                if (withImport === text) {
                    throw new Error("cannot find the import of './ids.js' in database/schema.ts")
                }
                return `${withImport.trimEnd()}\n${tableTs(n)}`
            },
            removals: [new RegExp(`^ {4}${n.idBrand},\\n`, 'gm')],
        },
        {
            path: p.httpRoutes,
            add: (text) =>
                insertBefore(
                    insertAfterLast(
                        text,
                        /from '#app\/features\/[^']+\/routes\.js'$/,
                        [`import { ${n.routes} } from '#app/features/${n.plural}/routes.js'`],
                        'the import of the routes (http-routes.ts)',
                    ),
                    /^\] satisfies HttpRouteList/,
                    [`    ${n.routes},`],
                    'the routes (http-routes.ts)',
                ),
            removals: [
                new RegExp(
                    `^import \\{\\s*${n.routes},?\\s*\\} from '#app/features/${escape(n.plural)}/routes\\.js'\\n`,
                    'gm',
                ),
                new RegExp(`^ {4}${n.routes},\\n`, 'gm'),
            ],
        },
    ]
}

const tableTs = (n) => `
// ${n.marker} (${UNSEALED}).
// The ${n.manyWords} of a user: every row has an owner and goes with the account.
export const ${n.tableConst} = pgTable(
    '${n.table}',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<${n.idBrand}>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        title: varchar('title', { length: 200 }).notNull(),
        body: text('body'),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        updatedAt: timestamp('updated_at')
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [index('${dbNamesOf(n).index}').on(table.userId, table.id.desc())],
)
`

// ---------------------------------------------------------------------------------------------
// Checks before writing

/** What makes the names unusable in this tree, one line each; empty when they are free. */
export function conflicts(root, n) {
    const p = pathsOf(n)
    const problems = []
    const at = (path) => join(root, path)
    for (const path of [p.feature, p.sharedFeature, p.docsUk, p.docsEn]) {
        if (existsSync(at(path))) problems.push(`${path} exists`)
    }
    if (migrationFolders(root, n).length > 0) {
        problems.push(`a migration *_${n.migration} exists in ${p.migrations}`)
    }
    // A name in a comment takes nothing: ids.ts shows `NoteId` as its example.
    const schema = withoutComments(readFileSync(at(p.schema), 'utf8'))
    if (new RegExp(`pgTable\\(\\s*'${n.table}'`).test(schema)) {
        problems.push(`table ${n.table} exists in ${p.schema}`)
    }
    for (const id of [n.tableConst, n.idBrand]) {
        if (new RegExp(`\\b${id}\\b`).test(schema)) problems.push(`${id} is a name in ${p.schema}`)
    }
    const exported = sharedExports(at(SHARED))
    for (const id of identifiersOf(n).shared) {
        if (exported.has(id)) problems.push(`${id} is exported by shared already`)
    }
    if (new RegExp(`\\b${n.idBrand}\\b`).test(withoutComments(readFileSync(at(p.ids), 'utf8')))) {
        problems.push(`${n.idBrand} exists in ${p.ids}`)
    }
    for (const file of contractFiles(root)) {
        const source = readFileSync(at(file), 'utf8')
        if (new RegExp(`'/${escape(n.plural)}(/|')`).test(source)) {
            problems.push(`the path /${n.plural} is taken in ${file}`)
        }
        if (new RegExp(`\\b${n.contracts}\\b`).test(source)) {
            problems.push(`${n.contracts} exists in ${file}`)
        }
    }
    const http = readFileSync(at(p.httpRoutes), 'utf8')
    if (new RegExp(`\\b${n.routes}\\b`).test(http))
        problems.push(`${n.routes} is in ${p.httpRoutes}`)
    if (new RegExp(`prefix: '${escape(n.plural)}'`).test(http)) {
        problems.push(`the prefix ${n.plural} is taken in ${p.httpRoutes}`)
    }
    // PostgreSQL names an index or a constraint once per schema, whatever the table.
    const { sequence, primaryKey, index, foreignKey } = dbNamesOf(n)
    for (const name of [sequence, primaryKey, index, foreignKey]) {
        if (schema.includes(`'${name}'`)) problems.push(`${name} is a name in ${p.schema}`)
        for (const folder of migrationDirs(root)) {
            const sql = join(root, p.migrations, folder, 'migration.sql')
            if (existsSync(sql) && readFileSync(sql, 'utf8').includes(`"${name}"`)) {
                problems.push(`${name} is a name in ${p.migrations}/${folder}/migration.sql`)
            }
        }
    }
    return problems
}

/**
 * A TypeScript source without its comments; strings and template literals are kept as they are
 * (`'a//b'` and `"/* x *\/"` are text, not comments). A name in a comment takes nothing.
 */
export function withoutComments(text) {
    let out = ''
    let i = 0
    while (i < text.length) {
        const c = text[i]
        if (c === "'" || c === '"' || c === '`') {
            let j = i + 1
            while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1
            out += text.slice(i, j + 1)
            i = j + 1
        } else if (c === '/' && text[i + 1] === '/') {
            while (i < text.length && text[i] !== '\n') i++
        } else if (c === '/' && text[i + 1] === '*') {
            const end = text.indexOf('*/', i + 2)
            i = end === -1 ? text.length : end + 2
        } else {
            out += c
            i++
        }
    }
    return out
}

/**
 * Removes the parent folders of `dirs` that are empty, then their parents while those are empty.
 * Returns the folders it removed, innermost first.
 */
function removeEmptyFolders(root, dirs) {
    const removed = []
    for (const dir of dirs) {
        let path = dirname(dir)
        while (path !== '.' && existsSync(join(root, path))) {
            if (readdirSync(join(root, path)).length > 0) break
            rmSync(join(root, path), { recursive: true, force: true })
            removed.push(path)
            path = dirname(path)
        }
    }
    return removed
}

/**
 * The contract modules of `shared`, by path from the root: shared/src/contracts/* and the
 * contract.ts of every feature folder in shared/src/features/.
 */
function contractFiles(root) {
    const files = readdirSync(join(root, SHARED, 'contracts')).map(
        (file) => `${SHARED}/contracts/${file}`,
    )
    const features = join(root, SHARED, 'features')
    if (existsSync(features)) {
        for (const name of readdirSync(features)) {
            const file = `${SHARED}/features/${name}/contract.ts`
            if (existsSync(join(root, file))) files.push(file)
        }
    }
    return files
}

/** The names the modules of `shared` export: the generated ones must not repeat them. */
function sharedExports(dir) {
    const names = new Set()
    const walk = (path) => {
        if (!existsSync(path)) return
        for (const entry of readdirSync(path, { withFileTypes: true })) {
            const file = join(path, entry.name)
            if (entry.isDirectory()) walk(file)
            else if (entry.name.endsWith('.ts')) {
                const source = readFileSync(file, 'utf8')
                for (const m of source.matchAll(
                    /^export (?:declare )?(?:const|let|type|interface|function|class|enum) (\w+)/gm,
                )) {
                    names.add(m[1])
                }
                for (const m of source.matchAll(/^export (?:type )?\{([^}]*)\}/gm)) {
                    for (const part of m[1].split(',')) {
                        const name = part
                            .trim()
                            .replace(/^type /, '')
                            .split(/\s+as\s+/)
                            .pop()
                        if (name !== undefined && name !== '') names.add(name)
                    }
                }
            }
        }
    }
    walk(dir)
    return names
}

/** A migration folder of drizzle-kit: a 14-digit timestamp, `_`, the name. */
const MIGRATION_FOLDER = /^\d{14}_/

/** The migration folders, oldest first (the folder names start with their timestamp). */
const migrationDirs = (root) => {
    const dir = join(root, `${BACKEND}/drizzle/migrations`)
    if (!existsSync(dir)) return []
    return readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && MIGRATION_FOLDER.test(entry.name))
        .map((entry) => entry.name)
        .sort()
}

/** The migration of the feature: exactly `<timestamp>_create_<table>` (not `*_create_x_<table>`). */
export const migrationFolders = (root, n) => {
    const own = new RegExp(`^\\d{14}_${escape(n.migration)}$`)
    return migrationDirs(root).filter((name) => own.test(name))
}

/** Files an operating system drops into a folder: never a file added by hand. */
const OS_JUNK = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])

/** The source folders the outside-reference check reads, and the file kinds it reads there. */
const SOURCE_EXTENSIONS = /\.(ts|tsx|mts|cts|js|mjs|cjs|vue)$/
const SKIPPED_FOLDERS = new Set(['node_modules', 'dist', 'coverage', '.vite'])

/** A module that declares tables or row ids: database/schema, database/ids, domain/ids. */
const SCHEMA_MODULE = /(^\.\/|database\/|domain\/)(schema|ids)(\.js)?$/

/**
 * Whether `code` takes `names` from a schema or ids module: a named import of one of them, or a
 * namespace import (`import * as schema`) whose members name one (relations.ts: `r.<table>`,
 * `<table>: {`). A local variable of the same word is not a use.
 */
function importsFromSchema(code, names) {
    const word = new RegExp(`^(?:type\\s+)?(${names.join('|')})(?:\\s+as\\s+\\w+)?$`)
    for (const m of code.matchAll(/import\s+(?:type\s+)?([^'";]*?)\s+from\s+'([^']+)'/g)) {
        if (!SCHEMA_MODULE.test(m[2])) continue
        const clause = m[1]
        const named = clause.match(/\{([^}]*)\}/)
        if (named !== null) {
            const hit = named[1]
                .split(',')
                .map((part) => part.trim().match(word))
                .find((match) => match !== null)
            if (hit !== undefined) return hit[1]
        }
        if (/\*\s+as\s+\w+/.test(clause)) {
            const member = code.match(
                new RegExp(`\\.\\s*(${names.join('|')})\\b|^\\s*(${names.join('|')})\\s*:`, 'm'),
            )
            if (member !== null) return member[1] ?? member[2]
        }
    }
    return null
}

/**
 * The files outside the generated set that still use the feature, one line each: an import of
 * its feature folders (`features/<name>/`, any prefix), its table constant or row id taken from
 * the schema or the ids, and a documentation link to its page.
 */
export function outsideReferences(root, n, generated) {
    const found = []
    const folder = new RegExp(`features/${escape(n.plural)}/`)
    const walk = (rel, visit) => {
        const abs = join(root, rel)
        if (!existsSync(abs)) return
        for (const entry of readdirSync(abs, { withFileTypes: true })) {
            const path = `${rel}/${entry.name}`
            if (entry.isDirectory()) {
                if (!SKIPPED_FOLDERS.has(entry.name)) walk(path, visit)
            } else if (!generated.has(path)) visit(path)
        }
    }
    const packages = join(root, 'packages')
    for (const pkg of existsSync(packages) ? readdirSync(packages) : []) {
        walk(`packages/${pkg}/src`, (path) => {
            if (!SOURCE_EXTENSIONS.test(path)) return
            const code = withoutComments(readFileSync(join(root, path), 'utf8'))
            if (folder.test(code)) {
                found.push(`${path} imports features/${n.plural}/`)
                return
            }
            const used = importsFromSchema(code, [n.tableConst, n.idBrand])
            if (used !== null) found.push(`${path} uses ${used}`)
        })
    }
    const page = new RegExp(`\\]\\((/en)?/backend/${escape(n.plural)}(#[^)]*)?\\)`)
    walk('documentation', (path) => {
        if (path.endsWith('.md') && page.test(readFileSync(join(root, path), 'utf8'))) {
            found.push(`${path} links to the page of ${n.plural}`)
        }
    })
    return found
}

// ---------------------------------------------------------------------------------------------
// Formatting and sealing

async function formatFiles(root, paths) {
    const prettier = await import('prettier')
    for (const path of paths) {
        const file = join(root, path)
        const options = (await prettier.resolveConfig(file)) ?? {}
        const source = readFileSync(file, 'utf8')
        writeFileSync(file, await prettier.format(source, { ...options, filepath: file }))
    }
}

/** Sets the hash of every written file and of the table block to the hash of its content. */
function sealFeature(root, n, paths) {
    for (const path of paths) {
        const file = join(root, path)
        writeFileSync(file, seal(readFileSync(file, 'utf8')))
    }
    const schema = join(root, pathsOf(n).schema)
    const text = readFileSync(schema, 'utf8')
    const block = text.match(tableBlock(n))
    if (block === null)
        throw new Error(`cannot find the table ${n.tableConst} it added to schema.ts`)
    writeFileSync(
        schema,
        text.replace(block[0], () => seal(block[0])),
    )
}

// ---------------------------------------------------------------------------------------------
// The migration

/** Only what a Node process needs: no database settings reach drizzle-kit (as the drift check). */
function minimalEnv() {
    const env = { NO_COLOR: '1' }
    for (const key of ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT']) {
        if (process.env[key] !== undefined) env[key] = process.env[key]
    }
    return env
}

const GENERATE_TIMEOUT_MS = 300_000

/**
 * The real `drizzle-kit generate` of `root`: `run({ schema, out, name })` writes the migrations of
 * the schema into `out` through a config without database settings (as check-migration-drift.ts
 * does): no .env and no running PostgreSQL. Answers like spawnSync. Tests pass their own `run`.
 */
function drizzleKitOf(root, log) {
    const backend = join(root, 'packages/backend')
    const bin = join(backend, 'node_modules/drizzle-kit/bin.cjs')
    let built = false
    return ({ schema, out, name }) => {
        if (!built && !existsSync(join(root, 'packages/shared/dist/index.js'))) {
            log('Building shared: drizzle-kit loads the schema, which imports its dist/.')
            const build = spawnSync('pnpm', ['--filter', 'shared', 'build'], {
                cwd: root,
                stdio: 'inherit',
            })
            if (build.status !== 0) throw new Error('pnpm --filter shared build failed')
        }
        built = true
        const work = mkdtempSync(join(tmpdir(), 'gen-resource-config-'))
        try {
            const config = join(work, 'drizzle.config.mjs')
            const settings = { schema, out, dialect: 'postgresql' }
            writeFileSync(config, `export default ${JSON.stringify(settings, null, 4)}\n`)
            const args = [bin, 'generate', '--config', config]
            if (name !== undefined) args.push('--name', name)
            // stdin closed: a question drizzle-kit would ask (a rename) fails instead of hanging.
            return spawnSync(process.execPath, args, {
                cwd: backend,
                env: minimalEnv(),
                stdio: ['ignore', 'pipe', 'pipe'],
                encoding: 'utf8',
                timeout: GENERATE_TIMEOUT_MS,
            })
        } finally {
            rmSync(work, { recursive: true, force: true })
        }
    }
}

/**
 * Runs `kit` against a temporary copy of the migrations of `root`, so the real folder is never
 * written. Answers the run and the folders it added, with their migration.sql.
 */
function generateIntoCopy(root, kit, name) {
    const p = `${BACKEND}/drizzle/migrations`
    const work = mkdtempSync(join(tmpdir(), 'gen-resource-'))
    const out = join(work, 'migrations')
    cpSync(join(root, p), out, { recursive: true })
    const before = new Set(readdirSync(out))
    let run
    try {
        run = kit({ schema: join(root, `${BACKEND}/database/schema.ts`), out, name })
    } catch (error) {
        rmSync(work, { recursive: true, force: true })
        throw error
    }
    const added = readdirSync(out)
        .filter((entry) => !before.has(entry))
        .map((entry) => {
            const sql = join(out, entry, 'migration.sql')
            return { name: entry, sql: existsSync(sql) ? readFileSync(sql, 'utf8') : '' }
        })
    return { run, added, out, cleanup: () => rmSync(work, { recursive: true, force: true }) }
}

const runFailure = (run) =>
    run.error !== undefined || run.status !== 0
        ? `${run.error?.message ?? `exit code ${String(run.status ?? run.signal)}`}:\n${run.stdout ?? ''}\n${run.stderr ?? ''}`
        : null

/**
 * The drift check before anything is written: the schema of `root` must match its migration
 * snapshots, or the migration of the feature would carry the other change too. Throws when not.
 */
function checkNoDrift(root, n, kit) {
    const { run, added, cleanup } = generateIntoCopy(root, kit, undefined)
    try {
        if (added.length > 0) {
            throw new Error(
                `Cannot generate ${n.plural}: ${BACKEND}/database/schema.ts has changes no migration ` +
                    'holds, and drizzle-kit would put them into the migration of the feature. ' +
                    'Add their migration first (make db-generate) or undo them; drizzle-kit would write:\n' +
                    added.map((entry) => `-- ${entry.name}/migration.sql\n${entry.sql}`).join('\n'),
            )
        }
        const failure = runFailure(run)
        if (failure !== null) {
            throw new Error(
                `Cannot generate ${n.plural}: the drift check (drizzle-kit generate) failed (${failure}`,
            )
        }
    } finally {
        cleanup()
    }
}

/**
 * Why `sql` is not the migration the generator writes for the feature: it must hold its table,
 * its index and its foreign key to users, and nothing else. A SQL line comment (the marker of the
 * generator) is not a statement. Empty when it is.
 */
export function migrationProblems(sql, n) {
    const t = escape(n.table)
    const db = dbNamesOf(n)
    const allowed = [
        new RegExp(`^CREATE TABLE "${t}" \\([^;]*\\);$`),
        new RegExp(`^CREATE INDEX "${escape(db.index)}" ON "${t}" \\([^;]*\\);$`),
        new RegExp(
            `^ALTER TABLE "${t}" ADD CONSTRAINT "${escape(db.foreignKey)}" FOREIGN KEY \\("user_id"\\) REFERENCES "users"\\("id"\\) ON DELETE CASCADE;$`,
        ),
    ]
    const statements = sql
        .replace(/^--(?!>)[^\n]*$/gm, '')
        .split('--> statement-breakpoint')
        .map((statement) => statement.trim())
        .filter((statement) => statement !== '')
    const problems = statements
        .filter((statement) => !allowed.some((pattern) => pattern.test(statement)))
        .map((statement) => `a statement that is not of ${n.table}: ${statement.split('\n')[0]}`)
    if (!statements.some((statement) => allowed[0].test(statement))) {
        problems.push(`no CREATE TABLE "${n.table}"`)
    }
    return problems
}

/**
 * Writes the migration of the feature: drizzle-kit runs against a temporary copy, and its folder
 * reaches the real migrations only when it is the one expected migration of this table alone.
 * Returns the folder it wrote.
 */
function generateMigration(root, n, kit) {
    const { run, added, out, cleanup } = generateIntoCopy(root, kit, n.migration)
    try {
        const failure = runFailure(run)
        if (failure !== null || added.length !== 1 || !added[0].name.endsWith(`_${n.migration}`)) {
            throw new Error(
                `drizzle-kit generate did not write one migration *_${n.migration} ` +
                    `(${failure ?? 'exit code 0'}; new: ${added.map((entry) => entry.name).join(', ') || 'none'})`,
            )
        }
        const problems = migrationProblems(added[0].sql, n)
        if (problems.length > 0) {
            throw new Error(
                `the migration ${added[0].name} holds more than the table ${n.table}:\n  - ` +
                    `${problems.join('\n  - ')}\n${added[0].sql}`,
            )
        }
        sealMigration(join(out, added[0].name), n)
        const target = `${pathsOf(n).migrations}/${added[0].name}`
        created.migrations.push(target)
        cpSync(join(out, added[0].name), join(root, target), { recursive: true })
        return target
    } finally {
        cleanup()
    }
}

/** The migration folders of the current generate run (module state, reset by each run). */
const created = { migrations: [] }

/**
 * Why removing the migration `folder` would break the chain: a later migration's snapshot names
 * it in `prevIds` (drizzle-kit 1.0 folder-per-migration snapshots), or a migration comes after it.
 * Only the newest migration of the chain is ever removed.
 */
export function chainProblems(root, folder) {
    const dir = join(root, `${BACKEND}/drizzle/migrations`)
    const snapshot = (name) => {
        try {
            return JSON.parse(readFileSync(join(dir, name, 'snapshot.json'), 'utf8'))
        } catch {
            return null
        }
    }
    const own = snapshot(folder)
    if (typeof own?.id !== 'string') {
        return [`${folder} has no snapshot.json with an id: cannot tell what builds on it`]
    }
    const later = new Set()
    for (const name of migrationDirs(root)) {
        if (name === folder) continue
        const prevIds = snapshot(name)?.prevIds
        if (name > folder || (Array.isArray(prevIds) && prevIds.includes(own.id))) later.add(name)
    }
    return [...later].map(
        (name) =>
            `the migration ${name} comes after ${folder} and builds on it (snapshot prevIds): ` +
            'remove the later migration first, or keep this feature and drop its table with a new migration',
    )
}

// ---------------------------------------------------------------------------------------------
// The migration folder: drizzle-kit writes it, the generator seals it

/** The SHA-256 of a file as the generator wrote it (no marker inside: snapshot.json). */
const bytesHash = (bytes) =>
    `sha256:${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}`

/** The files of a migration folder, by path from the folder, without OS junk. */
function folderFiles(dir) {
    const files = []
    const walk = (rel) => {
        for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
            const path = rel === '' ? entry.name : `${rel}/${entry.name}`
            if (entry.isDirectory()) walk(path)
            else if (!OS_JUNK.has(entry.name)) files.push(path)
        }
    }
    walk('')
    return files.sort()
}

/**
 * The marker line of a migration.sql: the hash of migration.sql itself first, then the hash of
 * every other file drizzle-kit wrote in the folder (snapshot.json), so --remove names the file
 * that changed. A SQL comment: the migrator runs it as part of the first statement, and the drift
 * check reads only the snapshots.
 */
const migrationMarker = (n, others) =>
    `-- ${n.marker} (${[UNSEALED, ...others.map(([path, hash]) => `${path} ${hash}`)].join('; ')}).\n`

/** The marker line of `sql` for this feature, parsed: the other files and their hashes, or null. */
function parseMigrationMarker(sql, n) {
    const line = sql.slice(0, sql.indexOf('\n') + 1 || sql.length)
    const match = new RegExp(
        `^-- ${escape(n.marker)} \\((sha256:[0-9a-f]{16})((?:; [^\\s;()]+ sha256:[0-9a-f]{16})*)\\)\\.\\n?$`,
    ).exec(line)
    if (match === null) return null
    const others = match[2]
        .split('; ')
        .filter((part) => part !== '')
        .map((part) => part.split(' '))
    return new Map(others)
}

/** Puts the marker on the first line of the migration.sql in `dir` and seals the folder. */
function sealMigration(dir, n) {
    const sql = join(dir, 'migration.sql')
    const others = folderFiles(dir)
        .filter((path) => path !== 'migration.sql')
        .map((path) => [path, bytesHash(readFileSync(join(dir, path)))])
    writeFileSync(sql, seal(migrationMarker(n, others) + readFileSync(sql, 'utf8')))
}

/**
 * Why the migration folder `dir` is not what the generator wrote, one line per file (`label` is
 * the folder as the user sees it): a file changed or deleted (skipped with `forceEdits`), a
 * folder without the marker (an older generator; skipped with `forceEdits`), a file added.
 */
export function migrationEdits(dir, label, n, { forceEdits = false } = {}) {
    const problems = []
    const sqlPath = join(dir, 'migration.sql')
    if (!existsSync(sqlPath)) return problems
    const sql = readFileSync(sqlPath, 'utf8')
    const others = parseMigrationMarker(sql, n)
    if (others === null) {
        if (!forceEdits) problems.push(`${label}/migration.sql ${NO_HASH}`)
        return problems
    }
    if (sealState(sql) !== 'sealed' && !forceEdits) {
        problems.push(`${label}/migration.sql ${EDITED_BY_HAND}`)
    }
    const files = folderFiles(dir)
    for (const [path, hash] of others) {
        if (!files.includes(path)) {
            if (!forceEdits)
                problems.push(
                    `${label}/${path} was deleted by hand (--force-edits removes the folder anyway)`,
                )
        } else if (bytesHash(readFileSync(join(dir, path))) !== hash && !forceEdits) {
            problems.push(`${label}/${path} ${EDITED_BY_HAND}`)
        }
    }
    for (const path of files) {
        if (path !== 'migration.sql' && !others.has(path))
            problems.push(`${label}/${path} was added by hand`)
    }
    return problems
}

// ---------------------------------------------------------------------------------------------
// Generate

/**
 * Writes the feature into `root`. `migration: false` skips drizzle-kit (the unit test of this
 * script); `drizzleKit` replaces its run (a test double); `format: false` skips Prettier. Before
 * anything is written, the schema must have no change without a migration. On a failure the tree
 * is put back as it was: the written files and folders go, the edited files get their earlier
 * text.
 */
export async function generate({
    root = REPO_ROOT,
    name,
    singular,
    migration = true,
    format = true,
    drizzleKit,
    log = console.log,
}) {
    const n = namesOf(name, singular)
    const problems = conflicts(root, n)
    if (problems.length > 0) {
        throw new Error(`Cannot generate ${n.plural}:\n  - ${problems.join('\n  - ')}`)
    }
    const kit = drizzleKit ?? drizzleKitOf(root, log)
    if (migration) checkNoDrift(root, n, kit)
    const p = pathsOf(n)
    const files = renderFiles(n)
    const changed = edits(n)
    // Every edited file as it was: a failure writes it back.
    const originals = new Map(
        changed.map((edit) => [edit.path, readFileSync(join(root, edit.path), 'utf8')]),
    )
    created.migrations = []
    try {
        for (const { path, content } of files) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), content)
        }
        for (const edit of changed) {
            writeFileSync(join(root, edit.path), edit.add(originals.get(edit.path)))
        }
        const written = files.map((file) => file.path)
        if (format) await formatFiles(root, [...written, ...changed.map((edit) => edit.path)])
        sealFeature(root, n, written)
        if (migration) written.push(generateMigration(root, n, kit))
        return { names: n, written, edited: changed.map((edit) => edit.path) }
    } catch (error) {
        // The folders and files did not exist before (conflicts() checked): all of them go.
        for (const path of [
            p.feature,
            p.sharedFeature,
            ...files.map((file) => file.path),
            ...created.migrations,
        ]) {
            rmSync(join(root, path), { recursive: true, force: true })
        }
        removeEmptyFolders(root, [p.sharedFeature])
        for (const [path, text] of originals) writeFileSync(join(root, path), text)
        throw error
    }
}

// ---------------------------------------------------------------------------------------------
// Remove: plan and check every change, then apply them all or none

/** The refs whose tree is merged work: a path there may be applied somewhere. */
const SHARED_REFS = ['origin/dev', 'origin/main', 'dev', 'main']

const git = (root, args) =>
    spawnSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

/**
 * Where each path is on a shared ref, and what could not be checked. Without a remote ref (or
 * with a fetch older than a day) the answer may be stale: the caller warns.
 */
function sharedBranchCheck(root, paths) {
    const refs = SHARED_REFS.filter(
        (ref) => git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).status === 0,
    )
    const warnings = []
    if (!refs.some((ref) => ref.startsWith('origin/'))) {
        warnings.push(
            'No origin/dev or origin/main here: cannot tell whether the feature is merged. Run `git fetch` first.',
        )
    } else {
        const fetchHead = git(root, ['rev-parse', '--git-path', 'FETCH_HEAD']).stdout.trim()
        const file = fetchHead === '' ? '' : resolve(root, fetchHead)
        const age = file !== '' && existsSync(file) ? Date.now() - statSync(file).mtimeMs : Infinity
        if (age > 24 * 60 * 60 * 1000) {
            warnings.push(
                'The last `git fetch` is older than a day: origin/dev may be stale. Run `git fetch` first.',
            )
        }
    }
    const found = []
    for (const path of paths) {
        for (const ref of refs) {
            if (git(root, ['cat-file', '-e', `${ref}:${path}`]).status === 0) {
                found.push(`${path} (${ref})`)
                break
            }
        }
    }
    return { found, warnings }
}

const EDITED_BY_HAND =
    'was changed by hand after it was generated (--force-edits removes it anyway)'
const NO_HASH =
    'has no content hash (an older generator wrote it): a hand edit cannot be told ' +
    '(--force-edits removes it anyway)'

/**
 * Everything `remove` would do, and why it must not: `deletes` (files and folders), `writes`
 * (the registration files with the generated lines taken out), `problems` (empty when the plan
 * may be applied) and `warnings`. Reads only.
 *
 * A problem is: a file of the feature without the marker for this name, a file added by hand in
 * its folders or its migration folder, a file, the table block or a file of the migration folder
 * whose content differs from what the generator wrote (skipped with `forceEdits`), a
 * registration line changed by hand (its name stays after the generated lines are taken out), a
 * migration that holds more than the table or that a later migration builds on, or a target on a shared branch (skipped with `force`).
 */
export function planRemoval(root, n, { force = false, forceEdits = false } = {}) {
    const p = pathsOf(n)
    const problems = []
    const known = new Set(renderFiles(n).map((file) => file.path))
    let present = 0
    for (const path of known) {
        const file = join(root, path)
        if (!existsSync(file)) continue
        present++
        const text = readFileSync(file, 'utf8')
        if (!hasMarker(text, n)) {
            problems.push(`${path} was not written by pnpm gen:resource ${n.plural} (no marker)`)
            continue
        }
        const state = sealState(text)
        if (state === 'changed' && !forceEdits) problems.push(`${path} ${EDITED_BY_HAND}`)
        if (state === 'unsealed' && !forceEdits) problems.push(`${path} ${NO_HASH}`)
    }
    for (const dir of [p.feature, p.sharedFeature]) {
        if (!existsSync(join(root, dir))) continue
        const walk = (rel) => {
            for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
                const path = `${rel}/${entry.name}`
                if (entry.isDirectory()) walk(path)
                else if (!known.has(path) && !OS_JUNK.has(entry.name)) {
                    problems.push(`${path} was added by hand`)
                }
            }
        }
        walk(dir)
    }

    const writes = []
    let hasTable = false
    const named = new RegExp(
        `\\b(${n.idBrand}|${n.routes}|${n.tableConst})\\b|features/${escape(n.plural)}/`,
    )
    for (const edit of edits(n)) {
        const before = readFileSync(join(root, edit.path), 'utf8')
        let after = before
        for (const pattern of edit.removals) {
            const count = after.match(pattern)?.length ?? 0
            if (count > 1)
                problems.push(`${edit.path} holds a generated line ${String(count)} times`)
            else after = after.replace(pattern, '')
        }
        if (edit.path === p.schema) {
            hasTable = new RegExp(`\\bexport const ${n.tableConst} = pgTable\\(`).test(before)
            const block = after.match(tableBlock(n))
            if (hasTable && block === null) {
                problems.push(`the table ${n.tableConst} in ${p.schema} has no generator marker`)
            } else if (block !== null) {
                const state = sealState(block[0])
                if (state === 'changed' && !forceEdits) {
                    problems.push(`the table ${n.tableConst} in ${p.schema} ${EDITED_BY_HAND}`)
                }
                if (state === 'unsealed' && !forceEdits) {
                    problems.push(`the table ${n.tableConst} in ${p.schema} ${NO_HASH}`)
                }
                after = after.replace(block[0], '')
            }
        }
        // A name left after the generated lines are out: a registration line changed by hand.
        if (named.test(withoutComments(after))) {
            problems.push(
                `${edit.path} still names ${n.plural} once the generated lines are out: ` +
                    'a registration line was changed by hand; put it back as generated or remove the feature by hand',
            )
        }
        if (after !== before) writes.push({ path: edit.path, text: after })
    }

    const migrations = migrationFolders(root, n).map((folder) => `${p.migrations}/${folder}`)
    for (const folder of migrationFolders(root, n)) {
        const sql = join(root, p.migrations, folder, 'migration.sql')
        const found = existsSync(sql)
            ? migrationProblems(readFileSync(sql, 'utf8'), n)
            : ['no migration.sql']
        for (const problem of found) problems.push(`${p.migrations}/${folder}: ${problem}`)
        problems.push(
            ...migrationEdits(join(root, p.migrations, folder), `${p.migrations}/${folder}`, n, {
                forceEdits,
            }),
        )
        problems.push(...chainProblems(root, folder))
    }
    if (present === 0 && !hasTable && migrations.length === 0) {
        problems.push(`nothing of pnpm gen:resource ${n.plural} is here`)
    }
    // Code or pages outside the generated set that use the feature would break once it is gone.
    const generated = new Set([...known, ...edits(n).map((edit) => edit.path)])
    for (const use of outsideReferences(root, n, generated)) {
        problems.push(`${use}: remove that use first, or keep the feature`)
    }

    const deletes = [p.feature, p.sharedFeature, p.docsUk, p.docsEn, ...migrations].filter((path) =>
        existsSync(join(root, path)),
    )
    const targets = [...[...known].filter((path) => existsSync(join(root, path))), ...migrations]
    const { found, warnings } = sharedBranchCheck(root, targets)
    if (found.length > 0 && !force) {
        problems.push(
            'it is merged (an applied migration is never edited; drop the table with a new ' +
                `migration instead; --force only for a local experiment): ${found.join(', ')}`,
        )
    }
    return { deletes, writes, problems, warnings }
}

/** Every file and folder under `path`, with the bytes of each file. */
function backup(root, path) {
    const dirs = []
    const files = []
    const walk = (rel) => {
        const abs = join(root, rel)
        if (statSync(abs).isDirectory()) {
            dirs.push(rel)
            for (const entry of readdirSync(abs)) walk(`${rel}/${entry}`)
        } else files.push([rel, readFileSync(abs)])
    }
    walk(path)
    return { dirs, files }
}

/**
 * Applies a checked plan. On a failure every step taken is undone: the edited files get their
 * text back, the deleted files and folders are written again. `faultAt` throws before that step
 * (the test of the undo).
 */
function applyPlan(root, plan, n, faultAt) {
    const saved = plan.deletes.map((path) => backup(root, path))
    const originals = plan.writes.map(({ path }) => [path, readFileSync(join(root, path))])
    const pruned = []
    let step = 0
    const next = () => {
        if (step++ === faultAt) throw new Error(`fault injected at step ${String(faultAt)}`)
    }
    try {
        for (const { path, text } of plan.writes) {
            next()
            writeFileSync(join(root, path), text)
        }
        for (const path of plan.deletes) {
            next()
            rmSync(join(root, path), { recursive: true, force: true })
        }
        next()
        // shared/src/features/ did not exist before the first generated feature: it goes when
        // empty.
        const p = pathsOf(n)
        pruned.push(...removeEmptyFolders(root, [p.feature, p.sharedFeature]))
    } catch (error) {
        try {
            for (const path of pruned.reverse()) mkdirSync(join(root, path), { recursive: true })
            for (const { dirs, files } of saved) {
                for (const dir of dirs) mkdirSync(join(root, dir), { recursive: true })
                for (const [path, bytes] of files) writeFileSync(join(root, path), bytes)
            }
            for (const [path, bytes] of originals) writeFileSync(join(root, path), bytes)
        } catch (restoreError) {
            throw new AggregateError(
                [error, restoreError],
                `Removing ${n.plural} failed, and putting the tree back failed too: inspect git ` +
                    'status and restore by hand (git checkout, git clean)',
                { cause: restoreError },
            )
        }
        throw new Error(
            `Removing ${n.plural} failed and was undone: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
        )
    }
}

/**
 * Takes a generated feature that is not merged yet back out of `root`: its files, its migration
 * and its lines in the shared files. Plans every change first and refuses (changing nothing) when
 * any of them is unsafe (planRemoval); then applies them all, or none.
 */
export function remove({
    root = REPO_ROOT,
    name,
    singular,
    force = false,
    forceEdits = false,
    faultAt,
    log = console.log,
}) {
    const n = namesOf(name, singular)
    const plan = planRemoval(root, n, { force, forceEdits })
    for (const warning of plan.warnings) log(`WARNING: ${warning}`)
    if (plan.problems.length > 0) {
        throw new Error(
            `Refusing to remove ${n.plural}; nothing was changed. Only what pnpm gen:resource wrote, ` +
                `unchanged, is removed.\n  - ${plan.problems.join('\n  - ')}`,
        )
    }
    applyPlan(root, plan, n, faultAt)
    for (const path of plan.deletes) log(`removed  ${path}`)
    for (const { path } of plan.writes) log(`edited   ${path}`)
    return { names: n, removed: plan.deletes, warnings: plan.warnings }
}

// ---------------------------------------------------------------------------------------------
// Command line

const USAGE = `Usage:
  pnpm gen:resource <kebab-plural> [--singular <kebab>]
  pnpm gen:resource --remove <kebab-plural> [--singular <kebab>] [--force] [--force-edits]

Generates an owner-scoped CRUD feature (list, get, create, update, delete for the signed-in user):
table, migration (drizzle-kit), app/features/<name>/, shared/src/features/<name>/ (contract and
schemas), the route registration and a documentation stub. Example: pnpm gen:resource demo-items
It refuses when database/schema.ts has a change without a migration (make db-generate first).

--remove takes back a generated feature that is not merged, all of it or nothing: only files
with the generator's marker whose content is what it wrote (--force-edits removes files, the
table and the migration edited by hand too), registration lines as generated, the newest
migration only (none builds on it), and nothing that is on origin/dev or origin/main (run git fetch first; --force
skips only that check). Docs: documentation/en/backend/gen-resource.md`

export function parseArgs(argv) {
    const options = {
        remove: false,
        force: false,
        forceEdits: false,
        singular: undefined,
        name: undefined,
    }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === '--remove') options.remove = true
        else if (arg === '--force') options.force = true
        else if (arg === '--force-edits') options.forceEdits = true
        else if (arg === '--singular') {
            const value = argv[++i]
            if (value === undefined || value.startsWith('-')) {
                throw new Error('--singular needs a value: --singular <kebab-name>')
            }
            options.singular = value
        } else if (arg === '--help' || arg === '-h') options.help = true
        else if (arg.startsWith('-')) throw new Error(`unknown option ${arg}`)
        else if (options.name === undefined) options.name = arg
        else throw new Error(`one name only (got ${options.name} and ${arg})`)
    }
    return options
}

async function main() {
    const options = parseArgs(process.argv.slice(2))
    if (options.help === true || options.name === undefined) {
        console.log(USAGE)
        process.exit(options.help === true ? 0 : 1)
    }
    if (options.remove) {
        const { names } = remove(options)
        console.log(`\nRemoved ${names.plural} and its lines in the shared files.`)
        console.log('A database that applied its migration still has the table: drop it by hand.')
        return
    }
    const { names: n, written, edited } = await generate(options)
    const rel = (path) => relative(process.cwd(), join(REPO_ROOT, path)) || path
    console.log(`Generated ${n.plural}:`)
    for (const path of written) console.log(`  created  ${rel(path)}`)
    for (const path of edited) console.log(`  edited   ${rel(path)}`)
    console.log(`
Routes (signed-in user): GET/POST /api/${n.plural}, GET/PATCH/DELETE /api/${n.plural}/:${n.idParam}

Next (each file is explained in documentation/en/backend/adding-a-feature.md):
  1. Shape the resource: the columns in database/schema.ts (then make db-generate), the
     schemas in shared/src/features/${n.plural}/schemas.ts, the transformer and its spec, the
     service rules (a rate limit or a per-user cap on create, if the resource needs one).
  2. make db-migrate, then make dev and call the routes (the curl recipe: step 10 of the tutorial).
  3. make check; make test-pg runs ${n.singular}-repository.pg.test.ts.
  4. Fill in the documentation stub in both locales.
Undo before it is merged: pnpm gen:resource --remove ${n.plural}`)
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
    main().catch((error) => {
        console.error(error instanceof Error ? error.message : error)
        process.exit(1)
    })
}
