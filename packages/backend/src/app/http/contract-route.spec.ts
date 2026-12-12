import { type } from '@arktype/type'
import { Result } from 'better-result'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { contract, wsContract } from 'shared/contracts'
import { CanonicalErrorResponseSchema } from 'shared/responses'

import type { HttpContext, RouteItem, groupRouteItem } from '#vendor/types/types.js'
import type { UserId } from '#app/shared/domain/ids.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
vi.mock('#vendor/utils/logger.js', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const {
    authenticatedGroup,
    defineAuthenticatedRoute,
    defineRoute,
    fromResult,
    hasLocalSchemas,
    signedInRoute,
} = await import('./contract-route.js')
const { routesHandler } = await import('#vendor/start/router.js')
const { notFound } = await import('#app/shared/errors/errors.js')

// docs/adr/0005-route-contracts.md, "Схеми біля маршруту": a route names its schemas next to its
// handler; the compiler checks them against the contract there. The handler answers what the
// response schema accepts; `fromResult` adapts one that answers an AppResult.

const NoteInputSchema = type({ text: '1 <= string <= 200', '+': 'reject' })
const NoteQuerySchema = type({ 'limit?': 'string.integer.parse' })
const NoteResponseSchema = type.or(
    { status: "'success'", id: 'string' },
    CanonicalErrorResponseSchema,
)
type NoteResponse = typeof NoteResponseSchema.infer
const ReadySchema = type({ status: "'ok' | 'unavailable'" })

const notes = {
    create: contract<typeof NoteInputSchema.inferIn, undefined, NoteResponse>()('post', '/notes'),
    list: contract<undefined, { limit?: number | string }, NoteResponse>()('get', '/notes'),
    remove: contract<undefined, undefined, NoteResponse>()('delete', '/notes/:noteId'),
    ready: contract<undefined, undefined, typeof ReadySchema.infer>()('get', '/notes/ready'),
}

/** A context with the parts the route layer reads. */
const contextOf = (userId: string | null) => ({
    auth: { check: () => userId !== null, getUserId: () => userId },
    httpData: { params: { noteId: '1' }, query: null, payload: { text: 'a' } },
    responseData: { status: 200, headers: [], cookies: [] },
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
    signal: new AbortController().signal,
})

const run = (route: RouteItem, context: ReturnType<typeof contextOf>): Promise<unknown> =>
    Promise.resolve((route.handler as (context: unknown) => unknown)(context))

const create = defineRoute({
    contract: notes.create,
    schemas: { body: NoteInputSchema, response: NoteResponseSchema },
    handler: fromResult((context: HttpContext<{ text: string }>) =>
        Result.ok({ id: context.httpData.payload?.text ?? '' }),
    ),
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
        expect(hasLocalSchemas(create)).toBe(true)
    })

    // /ready answers `ok | unavailable`: no success status, no AppResult.
    it('takes any answer the response schema accepts', async () => {
        const ready = defineRoute({
            contract: notes.ready,
            schemas: { response: ReadySchema },
            handler: () => ({ status: 'unavailable' as const }),
        })
        await expect(run(ready, contextOf(null))).resolves.toEqual({ status: 'unavailable' })
    })

    it('refuses a WS contract at start', () => {
        const event = wsContract<undefined, NoteResponse>()('notes:changed')
        expect(() =>
            defineRoute({
                // @ts-expect-error an HTTP route needs an HTTP contract
                contract: event,
                schemas: { response: NoteResponseSchema },
                handler: () => ({ status: 'success' as const, id: '1' }),
            }),
        ).toThrow('is a WS contract')
    })
})

describe('fromResult', () => {
    it('answers the value with status success', async () => {
        await expect(run(create, contextOf(null))).resolves.toEqual({
            status: 'success',
            id: 'a',
        })
    })

    // A value typed without `status` can still carry one at run time: the route's wins.
    it('sets the status after the value, so a value cannot replace it', async () => {
        const value = { id: '1', status: 'error' }
        const route = defineRoute({
            contract: notes.remove,
            schemas: { response: NoteResponseSchema },
            handler: fromResult((_context: HttpContext) => Result.ok<{ id: string }>(value)),
        })
        await expect(run(route, contextOf(null))).resolves.toEqual({
            id: '1',
            status: 'success',
        })
    })

    it('answers an error result with the canonical error and its status', async () => {
        const route = defineRoute({
            contract: notes.remove,
            schemas: { response: NoteResponseSchema },
            handler: fromResult((_context: HttpContext) =>
                Result.err(notFound('Note', 'Note not found')),
            ),
        })
        const context = contextOf(null)

        await expect(run(route, context)).resolves.toMatchObject({
            status: 'error',
            code: 'not_found',
        })
        expect(context.responseData.status).toBe(404)
    })
})

describe('an authenticated group', () => {
    const remove = defineAuthenticatedRoute({
        contract: notes.remove,
        schemas: { response: NoteResponseSchema },
        handler: fromResult((_context: HttpContext, userId: UserId) =>
            Result.ok({ id: String(userId) }),
        ),
        middlewares: ['can:kb.write'],
    })
    const group = authenticatedGroup({
        group: [remove],
        middlewares: ['session_web', 'csrf_guard'],
        permissions: ['kb.read'],
        prefix: 'notes',
    })
    const [route] = group.group as RouteItem[]

    // A permission before auth_guard would answer an anonymous request 403 instead of 401.
    it('runs its middlewares, then auth_guard, then the permissions of the group and the route', () => {
        const [normalized] = routesHandler([group])
        expect(normalized?.middlewares).toEqual([
            'session_web',
            'csrf_guard',
            'auth_guard',
            'can:kb.read',
            'can:kb.write',
        ])
        expect(hasLocalSchemas(route!)).toBe(true)
    })

    it('refuses at start a middleware that would run before auth_guard', () => {
        expect(() =>
            authenticatedGroup({
                group: [remove],
                middlewares: ['session_web', 'can:kb.read' as 'csrf_guard'],
                prefix: 'notes',
            }),
        ).toThrow('authenticatedGroup notes: can:kb.read cannot run before auth_guard')
    })

    it('hands the handler the id of the signed-in user', async () => {
        await expect(run(route!, contextOf('7'))).resolves.toEqual({ status: 'success', id: '7' })
    })

    it('answers 401 without a user and never calls the handler', async () => {
        const handler = vi.fn(() => ({ status: 'success' as const, id: '1' }))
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

describe('an authenticated route in a group with anonymous routes', () => {
    const handler = vi.fn((_context: HttpContext, userId: UserId) => ({
        status: 'success' as const,
        id: String(userId),
    }))
    const remove = signedInRoute(
        defineAuthenticatedRoute({
            contract: notes.remove,
            schemas: { response: NoteResponseSchema },
            handler,
            middlewares: ['can:kb.write'],
        }),
    )
    const group: groupRouteItem = {
        group: [create, remove],
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'notes',
    }

    // The same chain as in an authenticatedGroup; the anonymous route of the group keeps its own.
    it('runs the group middlewares, then auth_guard, then its own', () => {
        const [anonymous, guarded] = routesHandler([group])
        expect(anonymous?.middlewares).toEqual(['session_web', 'csrf_guard'])
        expect(guarded?.middlewares).toEqual([
            'session_web',
            'csrf_guard',
            'auth_guard',
            'can:kb.write',
        ])
        expect(hasLocalSchemas(remove)).toBe(true)
    })

    it('hands the handler the id of the signed-in user', async () => {
        await expect(run(remove, contextOf('7'))).resolves.toEqual({ status: 'success', id: '7' })
    })

    it('answers 401 without a user and never calls the handler', async () => {
        handler.mockClear()
        const context = contextOf(null)
        await expect(run(remove, context)).resolves.toMatchObject({
            status: 'error',
            code: 'unauthorized',
        })
        expect(context.responseData.status).toBe(401)
        expect(handler).not.toHaveBeenCalled()
    })
})

// Compiled with the spec, never called: each `@ts-expect-error` is a check that must fail.
function compileTimeChecks(): void {
    const ok = { status: 'success' as const, id: '1' }
    // The handler sees the payload and the query as the schemas parse them.
    defineRoute({
        contract: notes.list,
        schemas: { query: NoteQuerySchema, response: NoteResponseSchema },
        handler: (context) => {
            expectTypeOf(context.httpData.query).toEqualTypeOf<{ limit?: number }>()
            return ok
        },
    })
    defineRoute({
        contract: notes.create,
        schemas: { body: NoteInputSchema, response: NoteResponseSchema },
        handler: (context) => {
            expectTypeOf(context.httpData.payload).toEqualTypeOf<{ text: string } | null>()
            return ok
        },
    })
    defineAuthenticatedRoute({
        contract: notes.remove,
        schemas: { response: NoteResponseSchema },
        handler: (context, userId) => {
            expectTypeOf(context.httpData.params).toEqualTypeOf<{ noteId: string }>()
            expectTypeOf(userId).toEqualTypeOf<UserId>()
            return ok
        },
    })

    defineRoute({
        contract: notes.create,
        // @ts-expect-error the body schema is not the body type of the contract
        schemas: { body: type({ title: 'string' }), response: NoteResponseSchema },
        handler: () => ok,
    })
    defineRoute({
        contract: notes.remove,
        // @ts-expect-error the response schema is not the response type of the contract
        schemas: { response: type({ status: "'success'", id: 'number' }) },
        handler: () => ({ status: 'success' as const, id: 1 }),
    })
    defineRoute({
        contract: notes.list,
        // @ts-expect-error the contract has a query: its schema is required
        schemas: { response: NoteResponseSchema },
        handler: () => ok,
    })
    defineRoute({
        contract: notes.remove,
        schemas: { response: NoteResponseSchema },
        // @ts-expect-error the answer is not one the response schema accepts
        handler: () => ({ status: 'success' as const, id: 1 }),
    })
    defineRoute({
        contract: notes.remove,
        schemas: { response: NoteResponseSchema },
        // @ts-expect-error the success value of fromResult is not the contract's
        handler: fromResult((_context: HttpContext) => Result.ok({ id: 1 })),
    })
    defineRoute({
        contract: notes.ready,
        schemas: { response: ReadySchema },
        // @ts-expect-error fromResult answers status success, a contract without it refuses it
        handler: fromResult((_context: HttpContext) => Result.ok({})),
    })
    // A literal `status` of the value is replaced by the route, in the type as at run time: the
    // body is not `never` (which every answer type would accept), so a wrong field still shows.
    defineRoute({
        contract: notes.remove,
        schemas: { response: NoteResponseSchema },
        // @ts-expect-error a numeric id where the schema wants a string, behind status: 'ok'
        handler: fromResult((_context: HttpContext) => Result.ok({ status: 'ok' as const, id: 1 })),
    })
    const ErrorOnlySchema = type.or({ status: "'ok'", id: 'string' }, CanonicalErrorResponseSchema)
    const errorOnly = contract<undefined, undefined, typeof ErrorOnlySchema.infer>()(
        'get',
        '/notes/error-only',
    )
    defineRoute({
        contract: errorOnly,
        schemas: { response: ErrorOnlySchema },
        // @ts-expect-error the schema has no success branch, only `ok` and the canonical error
        handler: fromResult((_context: HttpContext) =>
            Result.ok({ status: 'ok' as const, id: '1' }),
        ),
    })
    defineRoute({
        contract: notes.create,
        schemas: { body: NoteInputSchema, response: NoteResponseSchema },
        // @ts-expect-error the handler wants a field the body schema does not have
        handler: (context: HttpContext<{ title: string }>) => ({
            status: 'success' as const,
            id: context.httpData.payload?.title ?? '',
        }),
    })

    const remove = defineAuthenticatedRoute({
        contract: notes.remove,
        schemas: { response: NoteResponseSchema },
        handler: () => ok,
    })
    // @ts-expect-error an authenticated route has its place in an authenticated group only
    const plain: groupRouteItem = { group: [remove], prefix: 'notes' }
    authenticatedGroup({
        group: [remove],
        // @ts-expect-error the group adds auth_guard itself
        middlewares: ['auth_guard'],
        prefix: 'notes',
    })
    authenticatedGroup({
        group: [remove],
        // @ts-expect-error a permission is checked after auth_guard: `permissions`, not here
        middlewares: ['can:kb.read'],
        prefix: 'notes',
    })
    expect(plain).toBeDefined()
}

describe('the compile-time checks above', () => {
    it('are compiled with the spec (the function is never called)', () => {
        expect(compileTimeChecks).toBeTypeOf('function')
    })
})
