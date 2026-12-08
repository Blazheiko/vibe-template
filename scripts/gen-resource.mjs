// Generates an owner-scoped CRUD feature of the backend, or removes one it generated:
//
//   pnpm gen:resource <kebab-plural> [--singular <kebab>]       (make gen-resource ARGS=…)
//   pnpm gen:resource --remove <kebab-plural> [--singular <kebab>] [--force]
//
// A feature is the rows of the signed-in user: a table with `title` and `body`, its migration
// (written by drizzle-kit, never by hand), the feature folder app/features/<name>/ (repository,
// transformer, service, controller, routes, index and their tests), the feature folder of
// `shared` (shared/src/features/<name>/: contract.ts, the client descriptor; schemas.ts, the
// request and response schemas), the registration in http-routes.ts and a documentation stub in
// both locales. Every file is Prettier-formatted. The names are refused when any of them is taken.
//
// `--remove` deletes what the generator wrote and takes its lines back out of the shared files.
// It refuses a migration that is already on origin/dev or origin/main (an applied migration is
// never edited; drop the table with a new migration instead), unless --force.
//
// Documentation: documentation/en/backend/gen-resource.md.

import { spawnSync } from 'node:child_process'
import {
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
    ...'fromResult repository load row describe it expect vi afterEach afterAll'.split(' '),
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
    const { shared, backend } = identifiersOf(names)
    const taken = [...shared, ...backend, names.one, Many].filter((id) => RESERVED.has(id))
    if (taken.length > 0) {
        throw new Error(
            `"${plural}" gives names the generated code already uses: ${taken.join(', ')}; ` +
                'pick another name (or --singular)',
        )
    }
    return names
}

/** True when `text` carries the generator's marker for exactly this feature. */
export const hasMarker = (text, n) => new RegExp(`${escape(n.marker)}(?![\\w-])`).test(text)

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
 * frontmatter of a page. Only files that carry it are ever removed.
 */
function withMarker(path, content, n) {
    if (!path.endsWith('.md')) return `// ${n.marker}.\n${content}`
    const end = content.indexOf('\n---\n', 4) + 5
    return `${content.slice(0, end)}\n<!-- ${n.marker} -->\n${content.slice(end)}`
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
import { afterAll, describe, expect, it, vi } from 'vitest'

import type { NormalizedEmail } from '#app/domain/email.js'
import type { UserId } from '#app/domain/ids.js'
import { hasPg } from '../../../test-support/pg-test-db.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// The ${n.manyWords} repository on a real PostgreSQL with the migrations applied: each query
// reaches the rows of their owner only.
describe.skipIf(!hasPg)('${n.oneWords} repository on PostgreSQL', async () => {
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

function removeMatch(text, pattern) {
    return text.replace(pattern, '')
}

/** The table block in schema.ts the generator wrote: its marker and comment, the pgTable call. */
const tableBlock = (n) =>
    new RegExp(
        `\\n// ${escape(n.marker)}\\.\\n(?:// [^\\n]*\\n)*export const ${escape(n.tableConst)} = pgTable\\(\\n[\\s\\S]*?\\n\\)\\n`,
    )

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
            remove: (text) =>
                removeMatch(
                    text,
                    new RegExp(
                        `^export const ${n.idBrand} = defineRowId\\('${n.idBrand}'\\)\\nexport type ${n.idBrand} = RowIdOf<typeof ${n.idBrand}>\\n`,
                        'm',
                    ),
                ),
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
            remove: (text) =>
                removeMatch(
                    removeMatch(text, new RegExp(`^ {4}${n.idBrand},\\n`, 'm')),
                    tableBlock(n),
                ),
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
            remove: (text) =>
                removeMatch(
                    removeMatch(
                        text,
                        new RegExp(
                            `^import \\{\\s*${n.routes},?\\s*\\} from '#app/features/${escape(n.plural)}/routes\\.js'\\n`,
                            'm',
                        ),
                    ),
                    new RegExp(`^ {4}${n.routes},\\n`, 'm'),
                ),
        },
    ]
}

const tableTs = (n) => `
// ${n.marker}.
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
    (table) => [index('${n.table}_user_id_id_idx').on(table.userId, table.id.desc())],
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

/** Removes the folders of `dirs` that are empty, then their parents while those are empty. */
function removeEmptyFolders(root, dirs) {
    for (const dir of dirs) {
        let path = dirname(dir)
        while (path !== '.' && existsSync(join(root, path))) {
            if (readdirSync(join(root, path)).length > 0) break
            rmSync(join(root, path), { recursive: true, force: true })
            path = dirname(path)
        }
    }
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

const migrationFolders = (root, n) => {
    const dir = join(root, pathsOf(n).migrations)
    return existsSync(dir)
        ? readdirSync(dir).filter((name) => name.endsWith(`_${n.migration}`))
        : []
}

// ---------------------------------------------------------------------------------------------
// Formatting and the migration

async function formatFiles(root, paths) {
    const prettier = await import('prettier')
    for (const path of paths) {
        const file = join(root, path)
        const options = (await prettier.resolveConfig(file)) ?? {}
        const source = readFileSync(file, 'utf8')
        writeFileSync(file, await prettier.format(source, { ...options, filepath: file }))
    }
}

/**
 * Runs `drizzle-kit generate` for the schema of `root` into its migrations folder, through a
 * config without database settings (as check-migration-drift.ts does): no .env and no running
 * PostgreSQL. Returns the folder it wrote.
 */
/** Only what a Node process needs: no database settings reach drizzle-kit (as the drift check). */
function minimalEnv() {
    const env = { NO_COLOR: '1' }
    for (const key of ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT']) {
        if (process.env[key] !== undefined) env[key] = process.env[key]
    }
    return env
}

const GENERATE_TIMEOUT_MS = 300_000

function generateMigration(root, n, log) {
    const backend = join(root, 'packages/backend')
    const drizzleKit = join(backend, 'node_modules/drizzle-kit/bin.cjs')
    if (!existsSync(join(root, 'packages/shared/dist/index.js'))) {
        log('Building shared: drizzle-kit loads the schema, which imports its dist/.')
        const build = spawnSync('pnpm', ['--filter', 'shared', 'build'], {
            cwd: root,
            stdio: 'inherit',
        })
        if (build.status !== 0) throw new Error('pnpm --filter shared build failed')
    }
    const work = mkdtempSync(join(tmpdir(), 'gen-resource-'))
    try {
        const config = join(work, 'drizzle.config.mjs')
        const settings = {
            schema: join(backend, 'src/database/schema.ts'),
            out: join(backend, 'src/drizzle/migrations'),
            dialect: 'postgresql',
        }
        writeFileSync(config, `export default ${JSON.stringify(settings, null, 4)}\n`)
        const before = new Set(readdirSync(settings.out))
        // stdin closed: a question drizzle-kit would ask (a rename) fails instead of hanging.
        const run = spawnSync(
            process.execPath,
            [drizzleKit, 'generate', '--config', config, '--name', n.migration],
            {
                cwd: backend,
                env: minimalEnv(),
                stdio: ['ignore', 'pipe', 'pipe'],
                encoding: 'utf8',
                timeout: GENERATE_TIMEOUT_MS,
            },
        )
        const added = readdirSync(settings.out).filter((name) => !before.has(name))
        // Whatever it wrote goes back with the rest of the feature on a failure.
        for (const name of added) created.migrations.push(`${pathsOf(n).migrations}/${name}`)
        if (
            run.error !== undefined ||
            run.status !== 0 ||
            added.length !== 1 ||
            !added[0].endsWith(`_${n.migration}`)
        ) {
            const reason = run.error?.message ?? `exit code ${String(run.status ?? run.signal)}`
            throw new Error(
                `drizzle-kit generate did not write one migration *_${n.migration} ` +
                    `(${reason}; new: ${added.join(', ') || 'none'}):\n${run.stdout}\n${run.stderr}`,
            )
        }
        const sql = readFileSync(join(settings.out, added[0], 'migration.sql'), 'utf8')
        if (!sql.includes(`CREATE TABLE "${n.table}"`)) {
            throw new Error(`the migration ${added[0]} does not create ${n.table}:\n${sql}`)
        }
        return `${pathsOf(n).migrations}/${added[0]}`
    } finally {
        rmSync(work, { recursive: true, force: true })
    }
}

/** The migration folders of the current generate run (module state, reset by each run). */
const created = { migrations: [] }

// ---------------------------------------------------------------------------------------------
// Generate and remove

/**
 * Writes the feature into `root`. `migration: false` skips drizzle-kit (the unit test of this
 * script); `format: false` skips Prettier. On a failure the tree is put back as it was: the
 * written files and folders go, the edited files get their earlier text.
 */
export async function generate({
    root = REPO_ROOT,
    name,
    singular,
    migration = true,
    format = true,
    log = console.log,
}) {
    const n = namesOf(name, singular)
    const problems = conflicts(root, n)
    if (problems.length > 0) {
        throw new Error(`Cannot generate ${n.plural}:\n  - ${problems.join('\n  - ')}`)
    }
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
        if (format) {
            await formatFiles(root, [
                ...files.map((file) => file.path),
                ...changed.map((edit) => edit.path),
            ])
        }
        const written = files.map((file) => file.path)
        if (migration) written.push(generateMigration(root, n, log))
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

/**
 * Why `remove` must not touch the feature: a file of its paths that the generator did not write
 * (no marker), a file added by hand in its folders, a table block without the marker, a
 * migration that does not create its table. Empty when every target is the generator's.
 */
export function provenanceProblems(root, n) {
    const p = pathsOf(n)
    const problems = []
    const known = new Set(renderFiles(n).map((file) => file.path))
    let present = 0
    for (const path of known) {
        const file = join(root, path)
        if (!existsSync(file)) continue
        present++
        if (!hasMarker(readFileSync(file, 'utf8'), n)) {
            problems.push(`${path} was not written by pnpm gen:resource ${n.plural} (no marker)`)
        }
    }
    for (const dir of [p.feature, p.sharedFeature]) {
        if (!existsSync(join(root, dir))) continue
        const walk = (rel) => {
            for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
                const path = `${rel}/${entry.name}`
                if (entry.isDirectory()) walk(path)
                else if (!known.has(path)) problems.push(`${path} was added by hand`)
            }
        }
        walk(dir)
    }
    const schema = readFileSync(join(root, p.schema), 'utf8')
    const hasTable = new RegExp(`\\bexport const ${n.tableConst} = pgTable\\(`).test(schema)
    if (hasTable && !tableBlock(n).test(schema)) {
        problems.push(`the table ${n.tableConst} in ${p.schema} has no generator marker`)
    }
    for (const folder of migrationFolders(root, n)) {
        const sql = join(root, p.migrations, folder, 'migration.sql')
        if (!existsSync(sql) || !readFileSync(sql, 'utf8').includes(`CREATE TABLE "${n.table}"`)) {
            problems.push(`${p.migrations}/${folder} does not create ${n.table}`)
        }
    }
    if (present === 0 && !hasTable)
        problems.push(`nothing of pnpm gen:resource ${n.plural} is here`)
    return problems
}

/**
 * Takes a generated feature that is not merged yet back out of `root`: its files, its migration
 * and its lines in the shared files. Refuses (and changes nothing) when a target was not written
 * by the generator, or when one is on a shared branch (`--force` skips only that check).
 */
export function remove({ root = REPO_ROOT, name, singular, force = false, log = console.log }) {
    const n = namesOf(name, singular)
    const p = pathsOf(n)
    const problems = provenanceProblems(root, n)
    if (problems.length > 0) {
        throw new Error(
            `Refusing to remove ${n.plural}: only what pnpm gen:resource wrote is removed.\n  - ` +
                problems.join('\n  - '),
        )
    }
    const migrations = migrationFolders(root, n).map((folder) => `${p.migrations}/${folder}`)
    const targets = [...renderFiles(n).map((file) => file.path), ...migrations].filter((path) =>
        existsSync(join(root, path)),
    )
    const { found, warnings } = sharedBranchCheck(root, targets)
    for (const warning of warnings) log(`WARNING: ${warning}`)
    if (found.length > 0 && !force) {
        throw new Error(
            `Refusing to remove ${n.plural}: it is merged (an applied migration is never edited; ` +
                `drop the table with a new migration instead). --force only for a local experiment.\n  - ` +
                found.join('\n  - '),
        )
    }
    const removed = []
    for (const path of [p.feature, p.sharedFeature, p.docsUk, p.docsEn, ...migrations]) {
        if (!existsSync(join(root, path))) continue
        rmSync(join(root, path), { recursive: true, force: true })
        removed.push(path)
    }
    // shared/src/features/ did not exist before the first generated feature: it goes when empty.
    removeEmptyFolders(root, [p.feature, p.sharedFeature])
    const untouched = []
    for (const edit of edits(n)) {
        const file = join(root, edit.path)
        const before = readFileSync(file, 'utf8')
        const after = edit.remove(before)
        if (after === before) untouched.push(edit.path)
        else writeFileSync(file, after)
    }
    for (const path of removed) log(`removed  ${path}`)
    const leftovers = untouched.filter((path) =>
        new RegExp(
            `\\b(${n.idBrand}|${n.routes}|${n.tableConst})\\b|features/${escape(n.plural)}/`,
        ).test(readFileSync(join(root, path), 'utf8')),
    )
    if (leftovers.length > 0) {
        throw new Error(
            `Removed the files, but these still name ${n.plural} (changed by hand?): ${leftovers.join(', ')}`,
        )
    }
    return { names: n, removed, warnings }
}

// ---------------------------------------------------------------------------------------------
// Command line

const USAGE = `Usage:
  pnpm gen:resource <kebab-plural> [--singular <kebab>]
  pnpm gen:resource --remove <kebab-plural> [--singular <kebab>] [--force]

Generates an owner-scoped CRUD feature (list, get, create, update, delete for the signed-in user):
table, migration (drizzle-kit), app/features/<name>/, shared/src/features/<name>/ (contract and
schemas), the route registration and a documentation stub. Example: pnpm gen:resource demo-items

--remove takes back a generated feature that is not merged: only files with the generator's
marker, and nothing that is on origin/dev or origin/main (run git fetch first; --force skips
only that check). Docs: documentation/en/backend/gen-resource.md`

export function parseArgs(argv) {
    const options = { remove: false, force: false, singular: undefined, name: undefined }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === '--remove') options.remove = true
        else if (arg === '--force') options.force = true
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
