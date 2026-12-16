import { test } from 'node:test'
import assert from 'node:assert/strict'

import { type } from '@arktype/type'

import { CsrfRejectReason, ErrorCode, ErrorCodeValues } from '../dist/errors/index.js'
import { ErrorCodeSchema } from '../dist/responses/error-code-schema.js'
import { EntityIdSchema, EntityIdStringSchema } from '../dist/brands/index.js'
import { MAX_ENTITY_ID, isValidEntityId } from '../dist/brand/index.js'
import {
    SUPPORT_HISTORY_DEFAULT_PAGE_SIZE,
    SUPPORT_HISTORY_MAX_PAGE_SIZE,
    SUPPORT_MESSAGE_MAX_LENGTH,
} from '../dist/limits/index.js'
import {
    PushSubscriptionTestInputSchema,
    SupportChatHistoryQuerySchema,
    SupportChatInputSchema,
} from '../dist/schemas/index.js'
import * as root from '../dist/index.js'

// ErrorCodeValues is derived from ErrorCode, so the two cannot drift; what is worth pinning is that
// the response schema takes exactly these codes and nothing else.
test('ErrorCodeSchema accepts every ErrorCode and nothing else', () => {
    assert.deepEqual([...ErrorCodeValues], Object.values(ErrorCode))
    assert.equal(new Set(ErrorCodeValues).size, ErrorCodeValues.length)
    for (const code of Object.values(ErrorCode)) {
        assert.equal(ErrorCodeSchema(code), code)
    }
    for (const bad of ['', 'BAD_REQUEST', 'teapot', 400, null]) {
        assert.ok(ErrorCodeSchema(bad) instanceof type.errors, JSON.stringify(bad))
    }
})

test('every CsrfRejectReason is a distinct snake_case word', () => {
    const reasons = Object.values(CsrfRejectReason)
    assert.equal(new Set(reasons).size, reasons.length)
    for (const reason of reasons) assert.match(reason, /^[a-z]+(_[a-z]+)*$/)
})

// The ids PostgreSQL's bigint holds, and the strings around the bound and the shape.
const VALID_IDS = ['1', '42', '9007199254740993', '999999999999999999', MAX_ENTITY_ID]
const INVALID_IDS = [
    '9223372036854775808',
    '9999999999999999999',
    '10000000000000000000',
    '0',
    '007',
    '-1',
    '-5',
    '0x10',
    '1.5',
    '1e3',
    '',
    'abc',
    ' 1',
    '1 ',
    '  ',
]

test('isValidEntityId takes canonical ids up to the bigint bound only', () => {
    assert.equal(MAX_ENTITY_ID, String(2n ** 63n - 1n))
    for (const value of VALID_IDS) assert.ok(isValidEntityId(value), value)
    for (const value of INVALID_IDS) assert.ok(!isValidEntityId(value), JSON.stringify(value))
})

test('an id past the bigint bound is refused with a readable message', () => {
    for (const schema of [EntityIdSchema, EntityIdStringSchema]) {
        const refused = schema('9223372036854775808')
        assert.ok(refused instanceof type.errors)
        assert.match(refused.summary, new RegExp(`at most ${MAX_ENTITY_ID}`))
        assert.doesNotMatch(refused.summary, /anonymous predicate/)
    }
})

test('EntityIdSchema and EntityIdStringSchema accept what isValidEntityId accepts', () => {
    assert.equal(EntityIdSchema('42'), '42')
    assert.equal(EntityIdStringSchema('42'), '42')
    for (const value of [...VALID_IDS, ...INVALID_IDS]) {
        const valid = isValidEntityId(value)
        assert.equal(!(EntityIdSchema(value) instanceof type.errors), valid, JSON.stringify(value))
        assert.equal(
            !(EntityIdStringSchema(value) instanceof type.errors),
            valid,
            JSON.stringify(value),
        )
    }
})

test('input schemas reject unknown keys and keep their limits', () => {
    assert.ok(PushSubscriptionTestInputSchema({ extra: 1 }) instanceof type.errors)
    assert.ok(PushSubscriptionTestInputSchema({ title: 'x'.repeat(201) }) instanceof type.errors)
    assert.deepEqual(PushSubscriptionTestInputSchema({ title: 't' }), { title: 't' })
    assert.ok(SupportChatInputSchema({ message: '' }) instanceof type.errors)
    assert.equal(SUPPORT_MESSAGE_MAX_LENGTH, 4000)
    assert.deepEqual(SupportChatInputSchema({ message: 'a'.repeat(SUPPORT_MESSAGE_MAX_LENGTH) }), {
        message: 'a'.repeat(SUPPORT_MESSAGE_MAX_LENGTH),
    })
    assert.ok(
        SupportChatInputSchema({ message: 'a'.repeat(SUPPORT_MESSAGE_MAX_LENGTH + 1) }) instanceof
            type.errors,
    )
    assert.deepEqual(SupportChatInputSchema({ message: 'hi', language: 'uk' }), {
        message: 'hi',
        language: 'uk',
    })
})

test('a support message may carry a client message id of safe characters', () => {
    const id = '3f2b8c1e-9d4a-4f6b-8a1e-0c5d7e9f1a2b'
    assert.deepEqual(SupportChatInputSchema({ message: 'hi', clientMessageId: id }), {
        message: 'hi',
        clientMessageId: id,
    })
    for (const bad of ['', 'a'.repeat(65), 'has space', 'semi;colon', 42]) {
        assert.ok(
            SupportChatInputSchema({ message: 'hi', clientMessageId: bad }) instanceof type.errors,
            JSON.stringify(bad),
        )
    }
})

test('the package root re-exports the guards', () => {
    assert.equal(typeof root.isWsChannel, 'function')
    assert.ok(Array.isArray(root.WS_CHANNELS))
})

test('shared/limits has no schema library behind it, so the browser can import it', async () => {
    const source = await import('node:fs').then((fs) =>
        fs.readFileSync(new URL('../dist/limits/index.js', import.meta.url), 'utf8'),
    )
    assert.doesNotMatch(source, /^import /m)
    assert.equal(root.SUPPORT_MESSAGE_MAX_LENGTH, SUPPORT_MESSAGE_MAX_LENGTH)
})

// The history is read a page at a time: the UI asks for the latest page and then for the ones
// before it (feat-063, D3). An unbounded read used to return the whole conversation.
test('the support history query is bounded and takes an opaque cursor', () => {
    assert.equal(SUPPORT_HISTORY_DEFAULT_PAGE_SIZE, 50)
    assert.equal(SUPPORT_HISTORY_MAX_PAGE_SIZE, 100)

    assert.deepEqual(SupportChatHistoryQuerySchema({}), { limit: 50 })
    assert.deepEqual(SupportChatHistoryQuerySchema({ limit: '20', cursor: 'v1.abc' }), {
        limit: 20,
        cursor: 'v1.abc',
    })
    assert.deepEqual(SupportChatHistoryQuerySchema({ limit: '100' }), { limit: 100 })

    for (const limit of ['0', '101', '-1', '1.5', 'many', '']) {
        assert.ok(
            SupportChatHistoryQuerySchema({ limit }) instanceof type.errors,
            `limit ${JSON.stringify(limit)}`,
        )
    }
    // Only the length of a cursor is checked here; its form is the backend's (invalid_cursor).
    for (const cursor of ['', 'x'.repeat(513)]) {
        assert.ok(SupportChatHistoryQuerySchema({ cursor }) instanceof type.errors, cursor)
    }
    assert.ok(!(SupportChatHistoryQuerySchema({ cursor: '!!!' }) instanceof type.errors))
    // The old parameter is refused, not ignored: a stale tab would read the first page again.
    assert.ok(SupportChatHistoryQuerySchema({ before: '812' }) instanceof type.errors)
})

// feat-075 (I): the limits the browser shows, the patterns it recognises and the schemas the server
// enforces come from one place. The browser cannot import the schemas (the validation engine is
// large), so this is where the two are held together.
test('the password limits are what every auth schema enforces', async () => {
    const { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } = await import('../dist/limits/index.js')
    const schemas = await import('../dist/schemas/index.js')
    const { PasswordSchema, VerifyEmailInputSchema } = schemas
    assert.equal(PASSWORD_MIN_LENGTH, 8)
    assert.equal(PASSWORD_MAX_LENGTH, 128)

    const ok = (length) => 'p'.repeat(length)
    assert.ok(!(PasswordSchema(ok(PASSWORD_MIN_LENGTH)) instanceof type.errors), 'min')
    assert.ok(!(PasswordSchema(ok(PASSWORD_MAX_LENGTH)) instanceof type.errors), 'max')
    assert.ok(PasswordSchema(ok(PASSWORD_MIN_LENGTH - 1)) instanceof type.errors, 'min - 1')
    assert.ok(PasswordSchema(ok(PASSWORD_MAX_LENGTH + 1)) instanceof type.errors, 'max + 1')

    // Every field named like a password, in every exported schema, is PasswordSchema; a new
    // schema with its own bounds fails here. The one exception is the email link, which takes
    // any non-empty password up to the longest (a shorter one is just a wrong password).
    const fields = []
    for (const [name, schema] of Object.entries(schemas)) {
        if (typeof schema !== 'function' || name === 'PasswordSchema') continue
        let props
        try {
            props = schema.props
        } catch {
            continue // not an object schema
        }
        for (const prop of props ?? []) {
            if (/password/i.test(prop.key)) fields.push([`${name}.${prop.key}`, prop.value])
        }
    }
    assert.ok(fields.length >= 10, `found ${fields.length} password fields`)
    for (const [field, value] of fields) {
        if (field === 'VerifyEmailInputSchema.password') continue
        assert.ok(value.equals(PasswordSchema), `${field} is PasswordSchema`)
    }

    const verify = (password) => VerifyEmailInputSchema({ token: 't', password })
    assert.ok(!(verify('p') instanceof type.errors), 'verify-email: 1')
    assert.ok(!(verify(ok(PASSWORD_MAX_LENGTH)) instanceof type.errors), 'verify-email: max')
    assert.ok(verify('') instanceof type.errors, 'verify-email: empty')
    assert.ok(verify(ok(PASSWORD_MAX_LENGTH + 1)) instanceof type.errors, 'verify-email: max + 1')
})

test('ENTITY_ID_PATTERN is the shape of an id (not its bound), and looksLikePhoneNumber what the phone check reads', async () => {
    const { ENTITY_ID_PATTERN, looksLikePhoneNumber } = await import('../dist/patterns/index.js')
    for (const value of VALID_IDS) assert.ok(ENTITY_ID_PATTERN.test(value), value)
    // 19 digits above the bound fit the pattern; isValidEntityId refuses them.
    assert.ok(ENTITY_ID_PATTERN.test('9999999999999999999'))
    for (const value of ['10000000000000000000', '0', '007', '-1', '1.5', '', 'abc', ' 1']) {
        assert.ok(!ENTITY_ID_PATTERN.test(value), JSON.stringify(value))
    }
    assert.equal(root.looksLikePhoneNumber, looksLikePhoneNumber)
    for (const value of ['+380501234567', ' 050 123 45 67 ', '(555) 123-4567']) {
        assert.ok(looksLikePhoneNumber(value), value)
    }
    for (const value of ['', 'jane@example.com', '12345', 'abc', '+1']) {
        assert.ok(!looksLikePhoneNumber(value), value)
    }
})

// feat-075 (I): the defaults of the query schemas are set with `.default()`; what they parse, and
// what they refuse, must stay what the old tuple-default casts gave.
test('the query schemas default and parse their strings as before', async () => {
    const {
        AdminKnowledgeBaseListQuerySchema,
        AdminOnlineHistoryListQuerySchema,
        AdminUserListQuerySchema,
        LlmTextUsageQuerySchema,
    } = await import('../dist/schemas/index.js')

    assert.deepEqual(AdminUserListQuerySchema({}), { limit: 50 })
    assert.deepEqual(AdminOnlineHistoryListQuerySchema({ cursor: 'c' }), { cursor: 'c', limit: 50 })
    assert.deepEqual(AdminKnowledgeBaseListQuerySchema({}), { page: 1, limit: 50 })
    assert.deepEqual(LlmTextUsageQuerySchema({}), { page: 1, limit: 50 })

    assert.deepEqual(
        AdminKnowledgeBaseListQuerySchema({ page: '3', limit: '200', category: 'x' }),
        {
            page: 3,
            limit: 200,
            category: 'x',
        },
    )
    const range = AdminUserListQuerySchema({ dateFrom: '2026-01-01', dateTo: '2026-02-01' })
    assert.ok(range.dateFrom instanceof Date && range.dateTo instanceof Date)

    for (const bad of [{ page: '0' }, { page: 'abc' }, { limit: '201' }, { limit: '0' }]) {
        assert.ok(
            AdminKnowledgeBaseListQuerySchema(bad) instanceof type.errors,
            JSON.stringify(bad),
        )
    }
    assert.ok(AdminUserListQuerySchema({ dateFrom: 'not a date' }) instanceof type.errors)
})

// The services clamp a page to MAX_PAGE_LIMIT, the schema rejects a larger `limit`;
// the bound is written twice (a constant and a schema literal), so it is checked here.
test('the page limit of the query schemas is MAX_PAGE_LIMIT', async () => {
    const { LimitIntFromString, MAX_PAGE_LIMIT, AdminUserListQuerySchema } =
        await import('../dist/schemas/index.js')

    assert.equal(LimitIntFromString(String(MAX_PAGE_LIMIT)), MAX_PAGE_LIMIT)
    assert.ok(LimitIntFromString(String(MAX_PAGE_LIMIT + 1)) instanceof type.errors)
    assert.ok(LimitIntFromString('0') instanceof type.errors)

    // The admin user list takes the cursor of the previous page as a string.
    const parsed = AdminUserListQuerySchema({ cursor: '42', limit: '100' })
    assert.deepEqual(parsed, { cursor: '42', limit: 100 })
})

// The cursor bound is written twice too (a constant and a schema literal).
test('a query cursor is 1 to CURSOR_MAX_LENGTH characters, of any alphabet', async () => {
    const { CURSOR_MAX_LENGTH, CursorQuerySchema, cursorPageQueryFields } =
        await import('../dist/schemas/index.js')
    assert.equal(CURSOR_MAX_LENGTH, 512)
    assert.equal(CursorQuerySchema('x'.repeat(CURSOR_MAX_LENGTH)), 'x'.repeat(CURSOR_MAX_LENGTH))
    assert.ok(CursorQuerySchema('x'.repeat(CURSOR_MAX_LENGTH + 1)) instanceof type.errors)
    assert.ok(CursorQuerySchema('') instanceof type.errors)
    // Garbage and an old cursor pass the schema: the backend answers them with invalid_cursor.
    assert.equal(CursorQuerySchema('!!!'), '!!!')

    const Query = type(cursorPageQueryFields({ defaultLimit: 7, maxLimit: 9 }))
    assert.deepEqual(Query({}), { limit: 7 })
    assert.deepEqual(Query({ cursor: 'c', limit: '9' }), { cursor: 'c', limit: 9 })
    assert.ok(Query({ limit: '10' }) instanceof type.errors)
})

test('a cursor page answers items and nextCursor with the fields of its list', async () => {
    const { cursorPageSchema } = await import('../dist/responses/index.js')
    const Page = cursorPageSchema(type({ id: 'string' }), { total: 'number' })
    const page = { status: 'success', items: [{ id: 'a' }], nextCursor: 'v1.x', total: 3 }
    assert.deepEqual(Page(page), page)
    assert.ok(Page({ ...page, total: undefined }) instanceof type.errors)
    assert.ok(Page({ ...page, nextCursor: undefined }) instanceof type.errors)
    assert.ok(Page({ ...page, items: [{ id: 1 }] }) instanceof type.errors)
    const error = { status: 'error', code: 'bad_request', message: 'm', reason: 'invalid_cursor' }
    assert.deepEqual(Page(error), error)
    const Bare = cursorPageSchema(type({ id: 'string' }))
    assert.deepEqual(Bare({ status: 'success', items: [], nextCursor: null }), {
        status: 'success',
        items: [],
        nextCursor: null,
    })
})

// The logout takes this browser's push endpoint, bounded like the push subscription's.
test('the logout body is empty or a push endpoint bounded like the push subscription', async () => {
    const { LogoutInputSchema } = await import('../dist/schemas/index.js')
    const rejected = (value) => LogoutInputSchema(value) instanceof type.errors
    assert.deepEqual(LogoutInputSchema({}), {})
    assert.ok(!rejected({ pushEndpoint: 'x' }))
    assert.ok(!rejected({ pushEndpoint: 'x'.repeat(500) }))
    assert.ok(rejected({ pushEndpoint: 'x'.repeat(501) }))
    assert.ok(rejected({ pushEndpoint: '' }))
    assert.ok(rejected({ pushEndpoint: 42 }))
    assert.ok(rejected({ pushEndpoint: 'x', other: 1 }))
})

// The bounds of a push subscription are the columns it is stored in.
test('the push subscription schemas bound every string and take no address from the client', async () => {
    const { CreateSubscriptionInputSchema, UpdateSubscriptionInputSchema } =
        await import('../dist/schemas/index.js')
    const base = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', p256dhKey: 'p', authKey: 'a' }
    const rejected = (schema, value) => schema(value) instanceof type.errors

    assert.deepEqual(CreateSubscriptionInputSchema(base), base)
    for (const [field, max] of [
        ['endpoint', 500],
        ['p256dhKey', 255],
        ['authKey', 255],
        ['userAgent', 1024],
        ['deviceType', 50],
        ['browserName', 100],
        ['browserVersion', 50],
        ['osName', 100],
        ['osVersion', 50],
        ['timezone', 50],
    ]) {
        assert.ok(
            !rejected(CreateSubscriptionInputSchema, { ...base, [field]: 'x'.repeat(max) }),
            `${field} of ${String(max)} characters is accepted`,
        )
        assert.ok(
            rejected(CreateSubscriptionInputSchema, { ...base, [field]: 'x'.repeat(max + 1) }),
            `${field} of ${String(max + 1)} characters is rejected`,
        )
    }
    // The state of the record is optional and a boolean.
    assert.ok(!rejected(CreateSubscriptionInputSchema, { ...base, isActive: false }))
    assert.ok(rejected(CreateSubscriptionInputSchema, { ...base, isActive: 'false' }))
    assert.ok(rejected(CreateSubscriptionInputSchema, { ...base, endpoint: '' }))
    assert.ok(rejected(CreateSubscriptionInputSchema, { ...base, ipAddress: '203.0.113.9' }))
    assert.ok(
        rejected(CreateSubscriptionInputSchema, {
            ...base,
            notificationTypes: Array.from({ length: 11 }, () => 'system'),
        }),
    )

    assert.ok(!rejected(UpdateSubscriptionInputSchema, { deviceType: 'x'.repeat(50) }))
    assert.ok(rejected(UpdateSubscriptionInputSchema, { deviceType: 'x'.repeat(51) }))
    assert.ok(rejected(UpdateSubscriptionInputSchema, { timezone: 'x'.repeat(51) }))
})

// docs/adr/0005-route-contracts.md: a contract is `{ method, path }` at run time, and its URL
// is built with real encoding.
test('a route contract is a method and a path, and builds its URL with encoding', async () => {
    const {
        adminContracts,
        authContracts,
        buildPath,
        buildQuery,
        buildUrl,
        contract,
        pushSubscriptionContracts,
    } = await import('../dist/contracts/index.js')

    assert.deepEqual({ ...authContracts.login }, { method: 'post', path: '/auth/login' })
    assert.deepEqual(
        { ...contract()('delete', '/notes/:noteId') },
        { method: 'delete', path: '/notes/:noteId' },
    )

    // A value with a slash, a question mark or a space stays one path segment.
    assert.equal(
        buildUrl(pushSubscriptionContracts.remove, { params: { subscriptionId: 'a/b?c d' } }),
        '/push-subscriptions/a%2Fb%3Fc%20d',
    )
    assert.equal(buildPath('/a/:x/b/:y', { x: '1', y: '2' }), '/a/1/b/2')
    assert.throws(() => buildPath('/a/:x', {}), /no value for the path parameter "x"/)
    assert.throws(() => buildPath('/a/:x', { x: '' }), /no value for the path parameter "x"/)

    // The query: empty values are left out, an array repeats its key, the order is kept.
    assert.equal(
        buildUrl(adminContracts.users, {
            query: { limit: 100, cursor: '2', userId: '', dateFrom: undefined, dateTo: null },
        }),
        '/admin/users?limit=100&cursor=2',
    )
    assert.equal(
        buildQuery({ tag: ['a b', 'c&d'], flag: false, n: 0 }),
        '?tag=a%20b&tag=c%26d&flag=false&n=0',
    )
    assert.equal(buildQuery({}), '')
    assert.equal(buildQuery(undefined), '')
})

test('the contracts module loads no schema', async () => {
    const { readFile, readdir } = await import('node:fs/promises')
    const directory = new URL('../dist/contracts/', import.meta.url)
    for (const file of await readdir(directory)) {
        if (!file.endsWith('.js')) continue
        const source = await readFile(new URL(file, directory), 'utf8')
        const imports = [...source.matchAll(/from '([^']+)'/g)].map((match) => match[1])
        assert.ok(
            imports.every((specifier) => specifier.startsWith('./')),
            `${file} imports only its own directory, got: ${imports.join(', ')}`,
        )
    }
})

// The bounds of the prompt and knowledge base schemas are their columns and what a
// provider accepts.
test('the prompt and knowledge base schemas bound their fields', async () => {
    const {
        PromptTestInputSchema,
        PromptUpdateInputSchema,
        SupportKnowledgeBaseCreateSchema,
        SupportKnowledgeBaseUpdateSchema,
    } = await import('../dist/schemas/index.js')
    const rejected = (schema, value) => schema(value) instanceof type.errors

    for (const value of [
        { maxTokens: -5 },
        { maxTokens: 0 },
        { maxTokens: 1.5 },
        { maxTokens: 100001 },
        { temperature: -0.1 },
        { temperature: 100 },
        { model: 'm'.repeat(101) },
        { content: 'c'.repeat(50001) },
    ]) {
        assert.ok(
            rejected(PromptUpdateInputSchema, value),
            `${JSON.stringify(value).slice(0, 40)} is rejected`,
        )
    }
    for (const value of [
        { maxTokens: 1 },
        { maxTokens: 100000 },
        { maxTokens: null },
        { temperature: 0 },
        { temperature: 2 },
        { temperature: null },
        { model: 'm'.repeat(100) },
        { model: null },
        {},
    ]) {
        assert.ok(
            !rejected(PromptUpdateInputSchema, value),
            `${JSON.stringify(value).slice(0, 40)} is accepted`,
        )
    }

    assert.ok(!rejected(PromptTestInputSchema, { message: 'm'.repeat(4000) }))
    assert.ok(rejected(PromptTestInputSchema, { message: 'm'.repeat(4001) }))
    assert.ok(rejected(PromptTestInputSchema, { message: '' }))

    const article = { title: 't', content: 'c' }
    assert.ok(!rejected(SupportKnowledgeBaseCreateSchema, { ...article, title: 't'.repeat(255) }))
    assert.ok(rejected(SupportKnowledgeBaseCreateSchema, { ...article, title: 't'.repeat(256) }))
    assert.ok(
        !rejected(SupportKnowledgeBaseCreateSchema, { ...article, category: 'c'.repeat(100) }),
    )
    assert.ok(rejected(SupportKnowledgeBaseCreateSchema, { ...article, category: 'c'.repeat(101) }))
    assert.ok(
        !rejected(SupportKnowledgeBaseCreateSchema, { ...article, content: 'c'.repeat(30000) }),
    )
    assert.ok(
        rejected(SupportKnowledgeBaseCreateSchema, { ...article, content: 'c'.repeat(30001) }),
    )
    assert.ok(rejected(SupportKnowledgeBaseUpdateSchema, { title: 't'.repeat(256) }))
    assert.ok(rejected(SupportKnowledgeBaseUpdateSchema, { category: 'c'.repeat(101) }))
    assert.ok(!rejected(SupportKnowledgeBaseUpdateSchema, { isActive: false }))
})

// One schema for an e-mail a client sends, used by every form that takes one.
test('EmailInputSchema takes a valid address of at most 255 characters, as the forms do', async () => {
    const { EmailInputSchema, ForgotPasswordInputSchema, LinkEmailStartInputSchema } =
        await import('../dist/schemas/index.js')
    // 64 + 1 + 3 × 62 + 4: DNS labels stay under 64 characters.
    const longest = `${'a'.repeat(64)}@${`${'b'.repeat(61)}.`.repeat(3)}test`
    assert.equal(longest.length, 255)
    for (const value of ['jane@example.com', ' Jane@Example.COM'.trim(), longest]) {
        assert.ok(!(EmailInputSchema(value) instanceof type.errors), value)
        assert.ok(!(ForgotPasswordInputSchema({ email: value }) instanceof type.errors), value)
        assert.ok(!(LinkEmailStartInputSchema({ email: value }) instanceof type.errors), value)
    }
    for (const value of ['', 'jane', 'jane@', `${longest}x`]) {
        assert.ok(EmailInputSchema(value) instanceof type.errors, value)
        assert.ok(ForgotPasswordInputSchema({ email: value }) instanceof type.errors, value)
    }
})

// The browser imports the contract of a feature folder (shared/features/<name>/contract): at run
// time it may load the contract helper alone, never its schemas.ts or ArkType. The bundle graph
// check proves the same on the frontend build, for the contracts the frontend imports.
test('a feature contract may load only the contract helper at run time', async () => {
    const { contractImportProblems } = await import('./feature-folders.js')
    assert.deepEqual(
        contractImportProblems(
            "import { contract } from '../../contracts/core.js';\nexport const c = {};\n",
        ),
        [],
    )
    assert.deepEqual(
        contractImportProblems(
            "import type { X } from './schemas.js';\nexport type { Y } from './schemas.js';\n",
        ),
        [],
    )
    assert.deepEqual(contractImportProblems("import { CreateSchema } from './schemas.js';\n"), [
        'loads ./schemas.js at run time',
    ])
    assert.deepEqual(contractImportProblems("export { CreateSchema } from './schemas.js';\n"), [
        'loads ./schemas.js at run time',
    ])
    assert.deepEqual(contractImportProblems("export * from './schemas.js';\n"), [
        'loads ./schemas.js at run time',
    ])
    assert.deepEqual(contractImportProblems("import './schemas.js';\n"), [
        'loads ./schemas.js at run time',
    ])
    assert.deepEqual(
        contractImportProblems("import {\n    type as t,\n} from '@arktype/type';\n"),
        ['loads @arktype/type at run time'],
    )
})

test('every built feature contract of this package passes that check', async () => {
    const { existsSync, readdirSync, readFileSync } = await import('node:fs')
    const { contractImportProblems } = await import('./feature-folders.js')
    const features = new URL('../dist/features/', import.meta.url)
    // No feature folder yet: nothing to check here (the test above shows the check works).
    if (!existsSync(features)) return
    for (const name of readdirSync(features)) {
        const file = new URL(`${name}/contract.js`, features)
        if (!existsSync(file)) continue
        assert.deepEqual(contractImportProblems(readFileSync(file, 'utf8')), [], name)
    }
})
