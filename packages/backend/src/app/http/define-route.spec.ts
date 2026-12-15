import { type, type Type } from '@arktype/type'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import {
    type adminWsContracts,
    type BodyOf,
    contract,
    multipartContract,
    navigationContract,
    type ResponseOf,
    type supportWsContracts,
    wsContract,
} from 'shared/contracts'
import {
    type AdminOnlineUsersWsResponseSchema,
    CanonicalErrorResponseSchema,
    type SupportChatResponseSchema,
    type SupportOpenChatResponseSchema,
} from 'shared/responses'

import type { HttpContext, WsContext } from '#vendor/types/types.js'
import type { HttpRouteList, WsRouteList } from '#app/http/kernel.js'
import type { ParamsOf, SuccessOf } from '#vendor/routing/contract-types.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
vi.mock('#vendor/utils/logger.js', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const { defineRoute, defineWsRoute } = await import('./contract-route.js')
const { routesHandler } = await import('#vendor/start/router.js')
const { getTypedPayload } = await import('#vendor/validation/get-typed-payload.js')
const { default: appConfig } = await import('#config/app.js')

// docs/adr/0005-route-contracts.md: an HTTP route declared through a contract takes its method
// and path from it and its schemas from the route (`defineRoute({ contract, schemas, handler })`);
// the compiler checks the schemas against the contract's types (`EntryCheck`). A WS route
// (ADR 0006) names its schemas the same way (`defineWsRoute({ contract, schemas, handler })`),
// checked by the same `EntryCheck`; there is no schema registry.

const NoteInputSchema = type({ text: '1 <= string <= 200', '+': 'reject' })
const NoteQuerySchema = type({ 'limit?': 'string.integer.parse', 'tag?': 'string' })
const NoteResponseSchema = type.or(
    { status: "'success'", id: 'string' },
    CanonicalErrorResponseSchema,
)
type NoteResponse = typeof NoteResponseSchema.infer

const notes = {
    create: contract<typeof NoteInputSchema.inferIn, undefined, NoteResponse>()('post', '/notes'),
    list: contract<undefined, { limit?: number | string; tag?: string }, NoteResponse>()(
        'get',
        '/notes',
    ),
    remove: contract<undefined, undefined, NoteResponse>()('delete', '/notes/:noteId'),
}

const answer = (): NoteResponse => ({ status: 'success', id: '1' })

const createSchemas = { body: NoteInputSchema, response: NoteResponseSchema }
const listSchemas = { query: NoteQuerySchema, response: NoteResponseSchema }
const removeSchemas = { response: NoteResponseSchema }

describe('defineRoute', () => {
    it('takes the method and the path from the contract and the schemas from the route', () => {
        const route = defineRoute({
            contract: notes.create,
            schemas: createSchemas,
            handler: answer,
            middlewares: ['auth_guard'],
        })

        expect(route).toMatchObject({
            url: '/notes',
            method: 'post',
            contractPath: '/notes',
            middlewares: ['auth_guard'],
            ResponseSchema: NoteResponseSchema,
        })
        expect(route.validator).toBeDefined()
        expect(route.queryValidator).toBeUndefined()
        expect('contract' in route).toBe(false)
    })

    it('wraps the query schema of a contract with a query', () => {
        const route = defineRoute({ contract: notes.list, schemas: listSchemas, handler: answer })

        expect(route.queryValidator).toBeDefined()
        expect(route.validator).toBeUndefined()
    })
})

// A multipart contract checks its text fields against the body schema and accepts only
// multipart; a navigation contract is a GET route like any other on the server.
describe('multipart and navigation contracts', () => {
    const EmptyFieldsSchema = type({ '+': 'reject' })
    const files = {
        upload: multipartContract<typeof EmptyFieldsSchema.inferIn, NoteResponse>()(
            'post',
            '/notes/:noteId/picture',
            ['picture'],
        ),
        picture: navigationContract<undefined, NoteResponse>()('/notes/:noteId/picture'),
    }
    const uploadSchemas = { body: EmptyFieldsSchema, response: NoteResponseSchema }

    it('the file list is the source of the body type: an optional file is an optional key', () => {
        const gallery = multipartContract<typeof EmptyFieldsSchema.inferIn, NoteResponse>()(
            'post',
            '/notes/:noteId/gallery',
            ['picture', { name: 'thumbnail', optional: true }],
        )
        type Files = BodyOf<typeof gallery>['files']
        const blob = { size: 1, type: 'image/png' }
        const withoutThumbnail: Files = { picture: blob }
        // @ts-expect-error the required file is missing
        const withoutPicture: Files = { thumbnail: blob }
        // @ts-expect-error a file the list does not name
        const unknownFile: Files = { picture: blob, other: blob }
        expect([withoutThumbnail, withoutPicture, unknownFile]).toHaveLength(3)

        const route = defineRoute({
            contract: gallery,
            schemas: uploadSchemas,
            handler: answer,
        })
        expect(route.multipartFiles).toEqual([
            { name: 'picture', required: true },
            { name: 'thumbnail', required: false },
        ])
    })

    it('a multipart route accepts multipart only and validates its fields', () => {
        const route = defineRoute({
            contract: files.upload,
            schemas: uploadSchemas,
            handler: answer,
        })

        expect(route).toMatchObject({
            url: '/notes/:noteId/picture',
            method: 'post',
            allowedContentTypes: ['multipart'],
        })
        expect(route.validator).toBeDefined()
    })

    it('a navigation route is a plain GET with its response schema', () => {
        const route = defineRoute({
            contract: files.picture,
            schemas: { response: NoteResponseSchema },
            handler: answer,
        })

        expect(route).toMatchObject({ url: '/notes/:noteId/picture', method: 'get' })
        expect(route.allowedContentTypes).toBeUndefined()
        expect(route.ResponseSchema).toBe(NoteResponseSchema)
    })

    // Compiled, never run.
    function multipartTypeChecks(): void {
        defineRoute({
            contract: files.upload,
            // @ts-expect-error — the fields schema of a multipart contract is checked too
            schemas: { body: NoteInputSchema, response: NoteResponseSchema },
            handler: answer,
        })
    }

    it('compiles its type checks', () => {
        expect(multipartTypeChecks).toBeTypeOf('function')
    })
})

describe('a contract route in the route table', () => {
    const remove = defineRoute({ contract: notes.remove, schemas: removeSchemas, handler: answer })

    it('gets its URL from the contract, inside the group that has its prefix', () => {
        const [route] = routesHandler([{ group: [remove], prefix: 'notes', middlewares: ['a'] }])

        expect(route?.url).toBe(`${appConfig.pathPrefix}/notes/:noteId`)
        expect(route?.method).toBe('del')
        expect(route?.parametersKey).toEqual(['noteId'])
        expect(route?.middlewares).toEqual(['a'])
    })

    it('works in nested groups and without a group', () => {
        const nested = routesHandler([
            { group: [{ group: [remove], prefix: '' }], prefix: 'notes' },
        ])
        const bare = routesHandler([remove])

        expect(nested[0]?.url).toBe(`${appConfig.pathPrefix}/notes/:noteId`)
        expect(bare[0]?.url).toBe(`${appConfig.pathPrefix}/notes/:noteId`)
    })

    it('refuses a contract placed in the group of another prefix', () => {
        expect(() => routesHandler([{ group: [remove], prefix: 'admin' }])).toThrow(
            'Route contract /notes/:noteId is declared in the route group "/admin"',
        )
        // A prefix that only looks alike is another prefix.
        expect(() => routesHandler([{ group: [remove], prefix: 'note' }])).toThrow(
            'the path of a contract has to start with the prefix of its group',
        )
    })
})

// Checked by the compiler, never run: schemas that are not their contract's do not compile, and
// neither does a handler that is not the route's.
function typeChecks(): void {
    const OtherInputSchema = type({ title: 'string' })
    const OtherResponseSchema = type.or(
        { status: "'success'", name: 'string' },
        CanonicalErrorResponseSchema,
    )
    type OtherResponse = typeof OtherResponseSchema.infer
    const otherAnswer = (): OtherResponse => ({ status: 'success', name: 'x' })

    defineRoute({
        contract: notes.create,
        // @ts-expect-error — the body schema of another route
        schemas: { body: OtherInputSchema, response: NoteResponseSchema },
        handler: answer,
    })

    defineRoute({
        contract: notes.create,
        // @ts-expect-error — the contract has a body, the route needs its schema
        schemas: { response: NoteResponseSchema },
        handler: answer,
    })

    defineRoute({
        contract: notes.remove,
        // @ts-expect-error — the contract has no body
        schemas: { body: NoteInputSchema, response: NoteResponseSchema },
        handler: answer,
    })

    defineRoute({
        contract: notes.create,
        // @ts-expect-error — the response schema of another route
        schemas: { body: NoteInputSchema, response: OtherResponseSchema },
        handler: otherAnswer,
    })

    defineRoute({
        contract: notes.list,
        // @ts-expect-error — the query schema has other keys than the contract's query
        schemas: { query: type({ 'page?': 'string' }), response: NoteResponseSchema },
        handler: answer,
    })

    defineRoute({
        contract: notes.list,
        schemas: {
            // @ts-expect-error — the keys agree, but the schema hands `limit` over as text, while
            // the contract lets a client send a number
            query: type({ 'limit?': 'string', 'tag?': 'string' }),
            response: NoteResponseSchema,
        },
        handler: answer,
    })

    defineRoute({
        contract: contract<undefined, { limit: number | string; tag?: string }, NoteResponse>()(
            'get',
            '/notes',
        ),
        // @ts-expect-error — a client may leave `limit` out of this schema, while the contract
        // requires it
        schemas: listSchemas,
        handler: answer,
    })

    defineRoute({
        contract: notes.list,
        // @ts-expect-error — the contract has a query, the route needs its schema
        schemas: { response: NoteResponseSchema },
        handler: answer,
    })

    defineRoute({
        contract: notes.create,
        schemas: createSchemas,
        // @ts-expect-error — the handler answers something the response schema does not allow
        handler: () => ({ status: 'success' as const, id: 7 }),
    })

    // The path parameters are the contract's.
    defineRoute({
        contract: notes.remove,
        schemas: removeSchemas,
        handler: (context) => {
            const noteId: string = context.httpData.params.noteId
            // @ts-expect-error — the contract has no `:id` segment
            const id: unknown = context.httpData.params.id
            return { status: 'success' as const, id: `${noteId}${String(id)}` }
        },
    })

    /** A controller method that reads `:noteId`, declared apart from the route. */
    const removeNote = (
        context: HttpContext<unknown, null, ParamsOf<typeof notes.remove>>,
    ): NoteResponse => ({ status: 'success', id: context.httpData.params.noteId })
    defineRoute({ contract: notes.remove, schemas: removeSchemas, handler: removeNote })
    // The same method on a contract whose segment is named otherwise.
    const byId = contract<undefined, undefined, NoteResponse>()('delete', '/notes/:id')
    defineRoute({
        contract: byId,
        schemas: removeSchemas,
        // @ts-expect-error — the handler reads `:noteId`, the contract has `:id`
        handler: removeNote,
    })

    defineRoute({
        contract: notes.create,
        schemas: createSchemas,
        // The payload is what the body schema of the route hands over.
        handler: (context) => {
            const text: string = context.httpData.payload?.text ?? ''
            // @ts-expect-error — the payload has no such field
            const missing: unknown = context.httpData.payload?.title
            return { status: 'success' as const, id: `${text}${String(missing)}` }
        },
    })

    // A schema or a contract that lost its type (`any`) is not "the same" as anything.
    const AnyBodySchema = NoteInputSchema as unknown as Type<any>
    const AnyResponseSchema = NoteResponseSchema as unknown as Type<any>
    const anyNotes = {
        create: contract<any, undefined, NoteResponse>()('post', '/notes'),
        read: contract<undefined, undefined, any>()('get', '/notes'),
    }

    defineRoute({
        contract: notes.create,
        // @ts-expect-error — the body schema infers `any`
        schemas: { body: AnyBodySchema, response: NoteResponseSchema },
        handler: answer,
    })

    defineRoute({
        contract: notes.remove,
        // @ts-expect-error — the response schema infers `any`
        schemas: { response: AnyResponseSchema },
        handler: answer,
    })

    defineRoute({
        contract: anyNotes.create,
        // @ts-expect-error — the body type of the contract is `any`
        schemas: createSchemas,
        handler: answer,
    })

    defineRoute({
        contract: anyNotes.read,
        // @ts-expect-error — the response type of the contract is `any`
        schemas: removeSchemas,
        handler: answer,
    })

    // Structurally equal types stay "the same": an intersection against the flat object, and a
    // readonly property against a mutable one.
    const shaped = {
        create: contract<{ text: string } & { tag?: string }, undefined, NoteResponse>()(
            'post',
            '/shaped',
        ),
        update: contract<{ readonly text: string }, undefined, NoteResponse>()('put', '/shaped'),
    }
    defineRoute({
        contract: shaped.create,
        schemas: { body: type({ text: 'string', 'tag?': 'string' }), response: NoteResponseSchema },
        handler: answer,
    })
    defineRoute({
        contract: shaped.update,
        schemas: { body: type({ text: 'string' }), response: NoteResponseSchema },
        handler: answer,
    })

    defineRoute({
        contract: notes.list,
        schemas: listSchemas,
        // The query is what the query schema of the route hands over.
        handler: (context) => {
            const limit: number | undefined = context.httpData.query.limit
            return { status: 'success' as const, id: String(limit) }
        },
    })

    // The handler is a plain function of its context, checked contravariantly: a
    // handler that needs more than the contract gives is refused (the bivariant TypedHandler
    // took any context related to the route's, in either direction).
    const createTagged = (context: HttpContext<{ text: string; tag: string }>): NoteResponse => ({
        status: 'success',
        id: context.httpData.payload?.tag ?? '',
    })
    defineRoute({
        contract: notes.create,
        schemas: createSchemas,
        // @ts-expect-error — the handler requires `tag`, the body schema does not give it
        handler: createTagged,
    })

    const removeWithText = (
        context: HttpContext<{ text: string }, null, ParamsOf<typeof notes.remove>>,
    ): NoteResponse => ({ status: 'success', id: context.httpData.payload?.text ?? '' })
    defineRoute({
        contract: notes.remove,
        schemas: removeSchemas,
        // @ts-expect-error — the route has no body, the handler reads a typed payload
        handler: removeWithText,
    })

    // Middleware names are the names of the HTTP kernel.
    defineRoute({
        contract: notes.create,
        schemas: createSchemas,
        handler: answer,
        middlewares: ['session_web', 'csrf_guard', 'auth_guard', 'can:users.read'],
    })
    defineRoute({
        contract: notes.create,
        schemas: createSchemas,
        handler: answer,
        // @ts-expect-error — no middleware has this name
        middlewares: ['auth_gaurd'],
    })
    defineRoute({
        contract: notes.create,
        schemas: createSchemas,
        handler: answer,
        // @ts-expect-error — a WS middleware on an HTTP route
        middlewares: ['ws_can:users.read'],
    })
    defineRoute({
        contract: notes.create,
        schemas: createSchemas,
        handler: answer,
        // @ts-expect-error — a permission the catalog does not have
        middlewares: ['can:users.everything'],
    })

    // `queryArrays` names keys of the contract's query.
    defineRoute({
        contract: notes.list,
        schemas: listSchemas,
        handler: answer,
        queryArrays: ['tag'],
    })
    defineRoute({
        contract: notes.list,
        schemas: listSchemas,
        handler: answer,
        // @ts-expect-error — the query of the contract has no `page`
        queryArrays: ['page'],
    })
    defineRoute({
        contract: notes.create,
        schemas: createSchemas,
        handler: answer,
        // @ts-expect-error — the contract has no query at all
        queryArrays: ['tag'],
    })

    // The middlewares of a group are checked by the list type of its transport (the
    // error is on the group: it fits neither a route nor a group of the list).
    const httpGroups = [
        {
            group: [
                defineRoute({ contract: notes.create, schemas: createSchemas, handler: answer }),
            ],
            prefix: 'notes',
            middlewares: ['session_web', 'auth_guard'],
        },
        // @ts-expect-error — a WS middleware on an HTTP group
        { group: [], prefix: 'notes', middlewares: ['ws_can:users.read'] },
        // @ts-expect-error — no middleware has this name
        { group: [], prefix: 'notes', middlewares: ['nope'] },
    ] satisfies HttpRouteList
    const wsGroups = [
        // @ts-expect-error — an HTTP middleware on a WS group
        { group: [], prefix: 'notes', middlewares: ['auth_guard'] },
    ] satisfies WsRouteList
    routesHandler([...httpGroups, ...wsGroups])
}

describe('the compile-time checks above', () => {
    it('are compiled with the spec (the function is never called)', () => {
        expect(typeChecks).toBeTypeOf('function')
    })
})

// ADR 0006, addendum 2026-12-08 (feat-387): a WS route through its contract, with its schemas next
// to it. The event comes from the contract, the payload and reply schemas from `schemas`, checked
// against the contract's types by the same `EntryCheck` as an HTTP route.
describe('defineWsRoute through a WS contract', () => {
    const MessageSchema = type({ text: '1 <= string <= 200', '+': 'reject' })
    // A payload schema that parses: the client sends `count` as text, the handler gets a number.
    const CountedSchema = type({ text: 'string', 'count?': 'string.integer.parse' })
    const ws = {
        say: wsContract<typeof MessageSchema.inferIn, NoteResponse>()('/notes/say'),
        ping: wsContract<undefined, NoteResponse>()('/notes/ping'),
        count: wsContract<typeof CountedSchema.inferIn, NoteResponse>()('/notes/count'),
    }
    const saySchemas = { body: MessageSchema, response: NoteResponseSchema }
    const pingSchemas = { response: NoteResponseSchema }

    it('takes the event from the contract and the schemas from the route', () => {
        const route = defineWsRoute({
            contract: ws.say,
            schemas: saySchemas,
            handler: answer,
            middlewares: ['ws_can:users.read'],
        })

        expect(route).toMatchObject({
            url: '/notes/say',
            method: 'ws',
            contractPath: '/notes/say',
            middlewares: ['ws_can:users.read'],
            ResponseSchema: NoteResponseSchema,
        })
        expect(route.validator?.describe?.()).toBe(MessageSchema)
        expect('contract' in route || 'schemas' in route).toBe(false)
        const ping = defineWsRoute({ contract: ws.ping, schemas: pingSchemas, handler: answer })
        expect(ping.validator).toBeUndefined()
        expect(ping.ResponseSchema).toBe(NoteResponseSchema)
    })

    it('validates the payload with the body schema of the route', () => {
        const route = defineWsRoute({ contract: ws.say, schemas: saySchemas, handler: answer })
        expect(route.validator?.validate({ text: 'hi' })).toEqual({
            ok: true,
            value: { text: 'hi' },
        })
        expect(route.validator?.validate({ text: 'hi', extra: 1 }).ok).toBe(false)
    })

    it('refuses at start an HTTP contract', () => {
        const define = defineWsRoute as (config: unknown) => unknown
        expect(() =>
            define({ contract: notes.create, schemas: createSchemas, handler: answer }),
        ).toThrow('Route contract post /notes is not a WS contract')
    })

    it('is refused at start by the HTTP defineRoute', () => {
        const define = defineRoute as (config: unknown) => unknown
        expect(() => define({ contract: ws.say, schemas: saySchemas, handler: answer })).toThrow(
            'Route contract ws /notes/say is a WS contract: declare it with defineWsRoute',
        )
    })

    it('gets its event inside the group that has its prefix', () => {
        const route = defineWsRoute({ contract: ws.ping, schemas: pingSchemas, handler: answer })
        const [normalized] = routesHandler([{ group: [route], prefix: 'notes' }])
        expect(normalized?.url).toBe(`${appConfig.pathPrefix}/notes/ping`)
        expect(() => routesHandler([{ group: [route], prefix: 'admin' }])).toThrow(
            'the path of a contract has to start with the prefix of its group',
        )
    })

    // Compiled, never run.
    function wsTypeChecks(): void {
        const OtherResponseSchema = type.or(
            { status: "'success'", name: 'string' },
            CanonicalErrorResponseSchema,
        )

        defineWsRoute({
            contract: ws.say,
            // @ts-expect-error — the payload schema of another event
            schemas: { body: type({ title: 'string' }), response: NoteResponseSchema },
            handler: answer,
        })

        defineWsRoute({
            contract: ws.say,
            // @ts-expect-error — the event has a payload, the route needs its schema
            schemas: pingSchemas,
            handler: answer,
        })

        defineWsRoute({
            contract: ws.ping,
            // @ts-expect-error — the event has no payload
            schemas: saySchemas,
            handler: answer,
        })

        defineWsRoute({
            contract: ws.ping,
            // @ts-expect-error — the reply schema of another event
            schemas: { response: OtherResponseSchema },
            handler: () => ({ status: 'success' as const, name: 'x' }),
        })

        defineWsRoute({
            contract: ws.ping,
            // @ts-expect-error — a WS contract has no query
            schemas: { query: type({ 'tag?': 'string' }), response: NoteResponseSchema },
            handler: answer,
        })

        // A schema or a contract that lost its type (`any`) is not "the same" as anything.
        defineWsRoute({
            contract: ws.say,
            // @ts-expect-error — the payload schema infers `any`
            schemas: { body: MessageSchema as unknown as Type<any>, response: NoteResponseSchema },
            handler: answer,
        })
        defineWsRoute({
            contract: ws.ping,
            // @ts-expect-error — the reply schema infers `any`
            schemas: { response: NoteResponseSchema as unknown as Type<any> },
            handler: answer,
        })
        defineWsRoute({
            contract: wsContract<any, NoteResponse>()('/notes/any'),
            // @ts-expect-error — the payload type of the contract is `any`
            schemas: saySchemas,
            handler: answer,
        })

        defineWsRoute({
            // @ts-expect-error — an HTTP contract is not a WS route
            contract: notes.create,
            schemas: createSchemas,
            handler: answer,
        })

        // The HTTP defineRoute refuses a WS contract, though its schemas fit it.
        defineRoute({
            // @ts-expect-error — a WS contract is not an HTTP route
            contract: ws.say,
            schemas: saySchemas,
            handler: answer,
        })

        defineWsRoute({
            contract: ws.ping,
            schemas: pingSchemas,
            // @ts-expect-error — the handler answers something the reply schema does not allow
            handler: () => ({ status: 'success' as const, id: 7 }),
        })

        // The payload is what the body schema hands over after parsing, not what a client sends.
        defineWsRoute({
            contract: ws.count,
            schemas: { body: CountedSchema, response: NoteResponseSchema },
            handler: (context) => {
                expectTypeOf(context).toEqualTypeOf<WsContext<{ text: string; count?: number }>>()
                expectTypeOf(getTypedPayload(context)).toEqualTypeOf<{
                    text: string
                    count?: number
                }>()
                return answer()
            },
        })
        defineWsRoute({
            contract: ws.say,
            schemas: saySchemas,
            handler: (context) => {
                const payload = getTypedPayload(context)
                const text: string = payload.text
                // @ts-expect-error — the payload has no such field
                const missing: unknown = payload.title
                return { status: 'success' as const, id: `${text}${String(missing)}` }
            },
        })

        // The contract and the schemas fix the payload; a handler written for another payload,
        // or one that needs more than the schema gives, is refused (checked contravariantly).
        const sayTitle = (context: WsContext<{ title: string }>): NoteResponse => ({
            status: 'success',
            id: context.requestId,
        })
        defineWsRoute({
            contract: ws.say,
            schemas: saySchemas,
            // @ts-expect-error — the handler reads a payload of another shape
            handler: sayTitle,
        })
        const sayTagged = (context: WsContext<{ text: string; tag: string }>): NoteResponse => ({
            status: 'success',
            id: context.requestId,
        })
        defineWsRoute({
            contract: ws.say,
            schemas: saySchemas,
            // @ts-expect-error — the handler requires `tag`, the payload schema does not give it
            handler: sayTagged,
        })
        const pingWithText = (context: WsContext<{ text: string }>): NoteResponse => ({
            status: 'success',
            id: context.requestId,
        })
        defineWsRoute({
            contract: ws.ping,
            schemas: pingSchemas,
            // @ts-expect-error — the event has no payload, the handler reads a typed one
            handler: pingWithText,
        })

        // Middleware names are the names of the WS kernel.
        defineWsRoute({
            contract: ws.ping,
            schemas: pingSchemas,
            handler: answer,
            // @ts-expect-error — an HTTP middleware on a WS route
            middlewares: ['auth_guard'],
        })
        defineWsRoute({
            contract: ws.ping,
            schemas: pingSchemas,
            handler: answer,
            // @ts-expect-error — no middleware has this name
            middlewares: ['ws_can:nothing'],
        })

        // What the frontend sees (`callWs` answers `ResponseOf` of the contract) is what the reply
        // schema of the application's WS routes describes, success branches compared.
        expectTypeOf<SuccessOf<ResponseOf<typeof supportWsContracts.chat>>>().toEqualTypeOf<
            SuccessOf<typeof SupportChatResponseSchema.infer>
        >()
        expectTypeOf<SuccessOf<ResponseOf<typeof supportWsContracts.openChat>>>().toEqualTypeOf<
            SuccessOf<typeof SupportOpenChatResponseSchema.infer>
        >()
        expectTypeOf<
            SuccessOf<ResponseOf<typeof adminWsContracts.subscribeOnlineUsers>>
        >().toEqualTypeOf<SuccessOf<typeof AdminOnlineUsersWsResponseSchema.infer>>()
    }

    it('compiles its type checks', () => {
        expect(wsTypeChecks).toBeTypeOf('function')
    })
})
