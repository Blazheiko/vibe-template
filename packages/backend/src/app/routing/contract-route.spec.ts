import { type } from '@arktype/type'
import { Result } from 'better-result'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { contract, wsContract } from 'shared/contracts'
import { CanonicalErrorResponseSchema } from 'shared/responses'

import type { HttpContext, RouteItem, groupRouteItem } from '#vendor/types/types.js'
import type { UserId } from '#app/domain/ids.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
vi.mock('#vendor/utils/logger.js', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const { authenticatedGroup, defineAuthenticatedRoute, defineRoute } =
    await import('./contract-route.js')
const { notFound } = await import('#app/services/shared/errors.js')

// docs/adr/0005-route-contracts.md, "Схеми біля маршруту": a route names its schemas next to its
// handler; the compiler checks them against the contract there, and the route adds
// `status: 'success'` and maps an error result.

const NoteInputSchema = type({ text: '1 <= string <= 200', '+': 'reject' })
const NoteQuerySchema = type({ 'limit?': 'string.integer.parse' })
const NoteResponseSchema = type.or(
    { status: "'success'", id: 'string' },
    CanonicalErrorResponseSchema,
)
type NoteResponse = typeof NoteResponseSchema.infer

const notes = {
    create: contract<typeof NoteInputSchema.inferIn, undefined, NoteResponse>()('post', '/notes'),
    list: contract<undefined, { limit?: number | string }, NoteResponse>()('get', '/notes'),
    remove: contract<undefined, undefined, NoteResponse>()('delete', '/notes/:noteId'),
    ping: contract<undefined, undefined, { status: 'ok' }>()('get', '/notes/ping'),
}

/** A context with the parts the route layer reads. */
const contextOf = (userId: string | null) => ({
    auth: { check: () => userId !== null, getUserId: () => userId },
    httpData: { params: { noteId: '1' }, query: null, payload: { text: 'a' } },
    responseData: { status: 200, headers: [], cookies: [] },
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
    signal: new AbortController().signal,
})

const run = (route: RouteItem, context: ReturnType<typeof contextOf>) =>
    (route.handler as (context: unknown) => Promise<unknown>)(context)

const create = defineRoute({
    contract: notes.create,
    schemas: { body: NoteInputSchema, response: NoteResponseSchema },
    handler: (context) => Result.ok({ id: context.httpData.payload?.text ?? '' }),
})

describe('defineRoute with the schemas next to it', () => {
    it('takes the method and the path from the contract and the schemas from the route', () => {
        expect(create).toMatchObject({
            method: 'post',
            url: '/notes',
            contractPath: '/notes',
            ResponseSchema: NoteResponseSchema,
        })
        expect(create.validator).toBeDefined()
        expect(create.queryValidator).toBeUndefined()
    })

    it('answers the value with status success', async () => {
        await expect(run(create, contextOf(null))).resolves.toEqual({
            status: 'success',
            id: 'a',
        })
    })

    it('answers an error result with the canonical error and its status', async () => {
        const route = defineRoute({
            contract: notes.remove,
            schemas: { response: NoteResponseSchema },
            handler: () => Result.err(notFound('Note', 'Note not found')),
        })
        const context = contextOf(null)

        await expect(run(route, context)).resolves.toMatchObject({
            status: 'error',
            code: 'not_found',
        })
        expect(context.responseData.status).toBe(404)
    })

    it('refuses a WS contract at start', () => {
        const event = wsContract<undefined, NoteResponse>()('notes:changed')
        expect(() =>
            defineRoute({
                // @ts-expect-error an HTTP route needs an HTTP contract
                contract: event,
                schemas: { response: NoteResponseSchema },
                handler: () => Result.ok({ id: '1' }),
            }),
        ).toThrow('is a WS contract')
    })
})

describe('an authenticated group', () => {
    const remove = defineAuthenticatedRoute({
        contract: notes.remove,
        schemas: { response: NoteResponseSchema },
        handler: (_context, userId) => Result.ok({ id: String(userId) }),
    })
    const group = authenticatedGroup({
        group: [remove],
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'notes',
    })
    const [route] = group.group as RouteItem[]

    it('adds auth_guard after the middlewares of the group', () => {
        expect(group.middlewares).toEqual(['session_web', 'csrf_guard', 'auth_guard'])
        expect(route).toMatchObject({ method: 'delete', url: '/notes/:noteId' })
    })

    it('hands the handler the id of the signed-in user', async () => {
        await expect(run(route!, contextOf('7'))).resolves.toEqual({ status: 'success', id: '7' })
    })

    it('answers 401 without a user and never calls the handler', async () => {
        const handler = vi.fn(() => Result.ok({ id: '1' }))
        const guarded = authenticatedGroup({
            group: [
                defineAuthenticatedRoute({
                    contract: notes.remove,
                    schemas: { response: NoteResponseSchema },
                    handler,
                }),
            ],
            prefix: 'notes',
        })
        const context = contextOf(null)

        await expect(run((guarded.group as RouteItem[])[0]!, context)).resolves.toMatchObject({
            status: 'error',
            code: 'unauthorized',
        })
        expect(context.responseData.status).toBe(401)
        expect(handler).not.toHaveBeenCalled()
    })

    it('answers 401 to a session id that is not a user id', async () => {
        await expect(run(route!, contextOf('not-a-row-id'))).resolves.toMatchObject({
            code: 'unauthorized',
        })
    })
})

// Compiled with the spec, never called: each `@ts-expect-error` is a check that must fail.
function compileTimeChecks(): void {
    // The handler sees the payload and the query as the schemas parse them.
    defineRoute({
        contract: notes.list,
        schemas: { query: NoteQuerySchema, response: NoteResponseSchema },
        handler: (context) => {
            expectTypeOf(context.httpData.query).toEqualTypeOf<{ limit?: number }>()
            return Result.ok({ id: '1' })
        },
    })
    defineRoute({
        contract: notes.create,
        schemas: { body: NoteInputSchema, response: NoteResponseSchema },
        handler: (context) => {
            expectTypeOf(context.httpData.payload).toEqualTypeOf<{ text: string } | null>()
            return Result.ok({ id: '1' })
        },
    })
    defineAuthenticatedRoute({
        contract: notes.remove,
        schemas: { response: NoteResponseSchema },
        handler: (context, userId) => {
            expectTypeOf(context.httpData.params).toEqualTypeOf<{ noteId: string }>()
            expectTypeOf(userId).toEqualTypeOf<UserId>()
            return Result.ok({ id: '1' })
        },
    })

    defineRoute({
        contract: notes.create,
        // @ts-expect-error the body schema is not the body type of the contract
        schemas: { body: type({ title: 'string' }), response: NoteResponseSchema },
        handler: () => Result.ok({ id: '1' }),
    })
    defineRoute({
        contract: notes.remove,
        // @ts-expect-error the response schema is not the response type of the contract
        schemas: { response: type({ status: "'success'", id: 'number' }) },
        handler: () => Result.ok({ id: 1 }),
    })
    defineRoute({
        contract: notes.list,
        // @ts-expect-error the contract has a query: its schema is required
        schemas: { response: NoteResponseSchema },
        handler: () => Result.ok({ id: '1' }),
    })
    defineRoute({
        contract: notes.remove,
        schemas: { response: NoteResponseSchema },
        // @ts-expect-error the value is not the success body of the contract
        handler: () => Result.ok({ id: 1 }),
    })
    defineRoute({
        contract: notes.create,
        schemas: { body: NoteInputSchema, response: NoteResponseSchema },
        // @ts-expect-error the handler wants a field the body schema does not have
        handler: (context: HttpContext<{ title: string }>) =>
            Result.ok({ id: context.httpData.payload?.title ?? '' }),
    })
    defineRoute({
        // @ts-expect-error the success answers of the contract do not carry status: success
        contract: notes.ping,
        schemas: { response: type({ status: "'ok'" }) },
        handler: () => Result.ok({}),
    })

    const remove = defineAuthenticatedRoute({
        contract: notes.remove,
        schemas: { response: NoteResponseSchema },
        handler: () => Result.ok({ id: '1' }),
    })
    // @ts-expect-error an authenticated route has its place in an authenticated group only
    const plain: groupRouteItem = { group: [remove], prefix: 'notes' }
    authenticatedGroup({
        group: [remove],
        // @ts-expect-error the group adds auth_guard itself
        middlewares: ['auth_guard'],
        prefix: 'notes',
    })
    expect(plain).toBeDefined()
}

describe('the compile-time checks above', () => {
    it('are compiled with the spec (the function is never called)', () => {
        expect(compileTimeChecks).toBeTypeOf('function')
    })
})
