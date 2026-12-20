// The domain mutants of `scripts/mutants.mjs` (docs/quality/code-quality-gaps.md, "P0. Mutation
// testing"). Each one is a single deliberate defect where a mistake costs the most: an owner
// check, a route permission, the MFA step, a one-time token, a transaction, a private field.
//
// A mutant:
// - `id`: stable, kebab-case; the row of docs/quality/mutants.md;
// - `category`, `description`: what the defect is, in one line;
// - `module`: the optional module (modules/<name>) its file belongs to, if any;
// - `file`: the file the edits apply to, from the repository root;
// - `edits`: exact `{ search, replace }` pairs applied in order (an edit may name its own `file`);
//   each `search` must occur exactly once in its file as it stands, otherwise the mutant is
//   INVALID;
// - `checks`: what runs, cheapest first: `tsc` (backend typecheck), `lint` (eslint on the edited
//   files),
//   `unit` (backend Vitest files), `pg` (backend PostgreSQL suite files, from packages/backend);
// - `targets`: the tests that must kill it. Each must execute (pass or fail, never skipped) in
//   both the control run and the mutated run, or the result is NOT_VERIFIED. `name` matches the
//   test's full name (describe titles and test title) by substring.
//
// A parameter whose only use a mutant removes is renamed with `_` in the same mutant, so the
// mutant models the defect, not an unused variable that tsc would report.

const NOTIFICATIONS = 'packages/backend/src/app/features/notifications/notification-repository.ts'
const PUSH_REPOSITORY =
    'packages/backend/src/app/features/push-subscriptions/push-subscription-repository.ts'
const ONE_TIME_TOKEN = 'packages/backend/src/app/shared/auth/one-time-token.ts'
const TOKEN_REPOSITORY = 'packages/backend/src/app/shared/auth/token-repository.ts'
const AUTH_SERVICE = 'packages/backend/src/app/features/auth/auth-service.ts'

// A resource as `pnpm gen:resource` writes it: no generated resource is committed, so these
// mutants edit the template in scripts/gen-resource.mjs and the runner generates the resource
// (`generate`) before the checks of each pass; the targets are the tests it generates.
const GEN_RESOURCE = 'scripts/gen-resource.mjs'
const GENERATED = ['pnpm', 'gen:resource', 'mutant-probes']
const GENERATED_PG = 'src/app/features/mutant-probes/mutant-probe-repository.pg.test.ts'

const PUSH_OWNERSHIP = 'src/app/features/push-subscriptions/push-subscription-ownership.pg.test.ts'
const TOKEN_RACE = 'src/app/features/auth/one-time-token-race.pg.test.ts'

/** @type {readonly import('../mutants.mjs').Mutant[]} */
export const MUTANTS = [
    {
        id: 'owner-notification-mark-read',
        category: 'owner check',
        description: 'markRead updates a notification by id alone; the read-back stays bound',
        file: NOTIFICATIONS,
        edits: [
            {
                search: '.where(and(eq(t.id, id), eq(t.userId, userId), isNull(t.readAt)))',
                replace: '.where(and(eq(t.id, id), isNull(t.readAt)))',
            },
        ],
        checks: {
            tsc: true,
            lint: true,
            pg: ['src/app/features/notifications/notification-repository.pg.test.ts'],
        },
        targets: [
            {
                file: 'src/app/features/notifications/notification-repository.pg.test.ts',
                name: "markRead of another user's notification answers null and leaves it unread",
            },
        ],
    },
    {
        id: 'owner-notification-mark-all',
        category: 'owner check',
        description: 'markAllUpTo marks every unread notification with id <= upTo, of any user',
        file: NOTIFICATIONS,
        edits: [
            {
                search: 'async markAllUpTo(userId: UserId, upTo: NotificationId)',
                replace: 'async markAllUpTo(_userId: UserId, upTo: NotificationId)',
            },
            {
                search: '.where(and(eq(t.userId, userId), lte(t.id, upTo), isNull(t.readAt)))',
                replace: '.where(and(lte(t.id, upTo), isNull(t.readAt)))',
            },
        ],
        checks: {
            tsc: true,
            lint: true,
            pg: [
                'src/app/features/notifications/notification-repository.pg.test.ts',
                'src/app/features/notifications/notification-http.pg.test.ts',
            ],
        },
        targets: [
            {
                file: 'src/app/features/notifications/notification-repository.pg.test.ts',
                name: 'markAllUpTo marks every id <= upTo, older pages too, and none above',
            },
            {
                file: 'src/app/features/notifications/notification-http.pg.test.ts',
                name: 'read-all marks every id <= upTo and none above',
            },
        ],
    },
    {
        id: 'owner-push-update',
        category: 'owner check',
        description: 'the push subscription update matches the id alone, not the owner',
        module: 'push',
        file: PUSH_REPOSITORY,
        edits: [
            {
                search: '.set({ ...data, updatedAt: new Date(), lastUsedAt: new Date() })\n            .where(and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.userId, userId)))',
                replace:
                    '.set({ ...data, updatedAt: new Date(), lastUsedAt: new Date() })\n            .where(eq(pushSubscriptions.id, id))',
            },
            {
                search: 'async update(userId, id, data, executor = db)',
                replace: 'async update(_userId, id, data, executor = db)',
            },
        ],
        checks: { tsc: true, lint: true, pg: [PUSH_OWNERSHIP] },
        targets: [
            {
                file: PUSH_OWNERSHIP,
                name: 'answers a foreign id like a missing one and leaks nothing',
            },
        ],
    },
    {
        id: 'owner-push-delete',
        category: 'owner check',
        description: 'DELETE of a push subscription removes a row by id alone, of any user',
        module: 'push',
        file: PUSH_REPOSITORY,
        edits: [
            {
                search: '.delete(pushSubscriptions)\n            .where(and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.userId, userId)))',
                replace:
                    '.delete(pushSubscriptions)\n            .where(eq(pushSubscriptions.id, id))',
            },
            {
                search: 'async delete(userId, id)',
                replace: 'async delete(_userId, id)',
            },
        ],
        checks: { tsc: true, lint: true, pg: [PUSH_OWNERSHIP] },
        targets: [
            {
                file: PUSH_OWNERSHIP,
                name: 'DELETE /:id answers 404 for a foreign id and keeps the row',
            },
        ],
    },
    {
        id: 'route-permission-mfa-reset',
        category: 'route permission',
        description: 'the MFA reset of another account needs users.read instead of users.mfa.reset',
        file: 'packages/backend/src/app/features/admin/routes.ts',
        edits: [
            {
                search: "permissions: ['users.mfa.reset'],",
                replace: "permissions: ['users.read'],",
            },
        ],
        checks: { tsc: true, lint: true, unit: ['src/app/http/route-permissions.spec.ts'] },
        targets: [
            {
                file: 'src/app/http/route-permissions.spec.ts',
                name: 'every one runs session_web, csrf_guard, auth_guard, then exactly one can:',
            },
        ],
    },
    {
        id: 'route-csrf-avatar',
        category: 'route middleware',
        description: 'the avatar upload and delete routes lose csrf_guard',
        file: 'packages/backend/src/app/features/avatar/routes.ts',
        edits: [
            {
                search: "middlewares: ['session_web', 'csrf_guard'],",
                replace: "middlewares: ['session_web'],",
            },
        ],
        // The CSRF rule over the whole route table lives in web-and-api-routes.spec.ts (feat-486).
        checks: { tsc: true, lint: true, unit: ['src/app/http/web-and-api-routes.spec.ts'] },
        targets: [
            {
                file: 'src/app/http/web-and-api-routes.spec.ts',
                name: 'every route with session_web also has csrf_guard right after it',
            },
            {
                file: 'src/app/http/web-and-api-routes.spec.ts',
                name: 'every route that changes data is a web route',
            },
        ],
    },
    {
        id: 'route-csrf-notifications',
        category: 'route middleware',
        description: 'the notification center group (mark read, preferences) loses csrf_guard',
        file: 'packages/backend/src/app/features/notifications/routes.ts',
        edits: [
            {
                search: "middlewares: ['session_web', 'csrf_guard'],",
                replace: "middlewares: ['session_web'],",
            },
        ],
        checks: { tsc: true, lint: true, unit: ['src/app/http/web-and-api-routes.spec.ts'] },
        targets: [
            {
                file: 'src/app/http/web-and-api-routes.spec.ts',
                name: 'every route with session_web also has csrf_guard right after it',
            },
            {
                file: 'src/app/http/web-and-api-routes.spec.ts',
                name: 'every route that changes data is a web route',
            },
        ],
    },
    {
        id: 'mfa-second-step-totp-only',
        category: 'MFA step',
        description:
            'a password sign-in of an account with TOTP only gets a session, no second step',
        file: 'packages/backend/src/app/features/mfa/mfa-sign-in-service.ts',
        edits: [
            {
                search: 'if (account.totp === undefined && account.passkeys === 0) return Result.ok(null)',
                replace: 'if (account.passkeys === 0) return Result.ok(null)',
            },
        ],
        checks: {
            tsc: true,
            lint: true,
            pg: ['src/app/features/mfa/mfa-sign-in-http.pg.test.ts'],
        },
        targets: [
            {
                file: 'src/app/features/mfa/mfa-sign-in-http.pg.test.ts',
                name: 'the password opens a ticket, not a session; the right code signs in at level 2',
            },
        ],
    },
    {
        id: 'mfa-staff-session-freshness',
        category: 'MFA step',
        description:
            'can:<permission> lets an enrolled staff member in with an AAL1 or stale session',
        file: 'packages/backend/src/app/http/permission-guard.ts',
        edits: [
            {
                search: "import { nowUnixMs } from 'shared/brand'\n",
                replace: '',
            },
            {
                search: 'async function staffMfaRefusal(context: HttpContext, userId: UserId)',
                replace: 'async function staffMfaRefusal(_context: HttpContext, userId: UserId)',
            },
            {
                search: 'import { staffPolicy, staffSessionMeets } from',
                replace: 'import { staffPolicy } from',
            },
            {
                search: '    if (!staffSessionMeets(context.session.sessionInfo?.data.auth, nowUnixMs())) {\n        return MFA_REASONS.mfaSessionRequired\n    }\n',
                replace: '',
            },
        ],
        checks: { tsc: true, lint: true, unit: ['src/app/http/permission-guard.spec.ts'] },
        targets: [
            {
                file: 'src/app/http/permission-guard.spec.ts',
                name: 'an enrolled admin with an AAL1 session: 403 mfa_session_required',
            },
        ],
    },
    {
        id: 'token-mark-used-twice',
        category: 'one-time token',
        description: 'consuming a one-time token no longer requires used_at IS NULL',
        file: TOKEN_REPOSITORY,
        edits: [
            {
                search: '.set({ usedAt: statementTime })\n                .where(and(eq(t.id, id), isNull(t.usedAt), gt(t.expiresAt, statementTime)))',
                replace:
                    '.set({ usedAt: statementTime })\n                .where(and(eq(t.id, id), gt(t.expiresAt, statementTime)))',
            },
        ],
        checks: { tsc: true, lint: true, pg: [TOKEN_RACE] },
        targets: [
            {
                file: TOKEN_RACE,
                name: 'lets exactly one of two concurrent resets with one token win',
            },
            { file: TOKEN_RACE, name: 'lets exactly one of two concurrent verifications win' },
        ],
    },
    {
        id: 'token-first-look-ignores-used',
        category: 'one-time token',
        description: 'the first look at a token (findUsableToken) accepts a token already used',
        file: ONE_TIME_TOKEN,
        edits: [
            {
                search: '    if (token.usedAt !== null) {\n        return Result.err(answers.used)\n    }\n\n',
                replace: '',
            },
        ],
        checks: {
            tsc: true,
            lint: true,
            unit: ['src/app/shared/auth/one-time-token.spec.ts'],
            pg: [TOKEN_RACE],
        },
        targets: [
            {
                file: 'src/app/shared/auth/one-time-token.spec.ts',
                name: 'answers `used` for a used token and burns nothing',
            },
            { file: TOKEN_RACE, name: 'refuses a token that was already used' },
        ],
    },
    {
        id: 'tx-token-consumed-outside',
        category: 'transaction',
        description: 'runTokenTransaction marks the token used outside its transaction',
        file: ONE_TIME_TOKEN,
        edits: [
            {
                search: 'const consumed = await repository.markUsed(token.id, tx)\n        if (consumed === undefined) return unusable()',
                replace:
                    'const consumed = await repository.markUsed(token.id)\n        if (consumed === undefined) return unusable()',
            },
        ],
        checks: {
            tsc: true,
            lint: true,
            unit: ['src/app/shared/auth/one-time-token.spec.ts'],
            pg: [TOKEN_RACE],
        },
        targets: [
            {
                file: 'src/app/shared/auth/one-time-token.spec.ts',
                name: 'locks, consumes, applies and retires the other tokens in that order, in one transaction',
            },
            {
                file: TOKEN_RACE,
                name: 'rolls the password and the token back when the request fails after the write',
            },
        ],
    },
    {
        id: 'tx-split-change-password',
        category: 'transaction',
        description:
            'change-password commits the new password in one transaction, retires the reset links in another',
        file: AUTH_SERVICE,
        edits: [
            {
                search: [
                    '        const updated = await withTransaction(async (tx) => {',
                    '            const changed = await userRepository.changePasswordIfCurrent(',
                    '                userId,',
                    '                storedPassword,',
                    '                presentedSessionToken,',
                    '                { password: newPasswordHash, sessionToken: rotatedSessionToken },',
                    '                tx,',
                    '            )',
                    '            if (changed === undefined) return undefined',
                ].join('\n'),
                replace: [
                    '        const changed = await withTransaction((first) =>',
                    '            userRepository.changePasswordIfCurrent(',
                    '                userId,',
                    '                storedPassword,',
                    '                presentedSessionToken,',
                    '                { password: newPasswordHash, sessionToken: rotatedSessionToken },',
                    '                first,',
                    '            ),',
                    '        )',
                    '        const updated = await withTransaction(async (tx) => {',
                    '            if (changed === undefined) return undefined',
                ].join('\n'),
            },
        ],
        checks: {
            tsc: true,
            lint: true,
            pg: ['src/app/features/auth/reauth-and-reset-links.pg.test.ts'],
        },
        targets: [
            {
                file: 'src/app/features/auth/reauth-and-reset-links.pg.test.ts',
                name: 'a failure retiring the links rolls the password change back',
            },
        ],
    },
    {
        id: 'private-field-init-user',
        category: 'private field',
        description:
            'GET /main/init spreads the whole users row (password hash, session token) into user',
        file: 'packages/backend/src/app/features/main/init-user-transformer.ts',
        edits: [
            {
                search: '        return {\n            id: toEntityId(user.id),',
                replace:
                    '        return {\n            ...user,\n            id: toEntityId(user.id),',
            },
        ],
        checks: {
            tsc: true,
            lint: true,
            unit: ['src/app/features/main/init-user-transformer.spec.ts'],
        },
        targets: [
            {
                file: 'src/app/features/main/init-user-transformer.spec.ts',
                name: 'a column it does not list never reaches the answer',
            },
        ],
    },
    {
        id: 'private-field-admin-user-phone',
        category: 'private field',
        description: 'the admin user list (users.read) answers the phone number of every user',
        file: 'packages/backend/src/app/features/admin/admin-user-service.ts',
        edits: [
            {
                file: 'packages/backend/src/app/shared/user/user-repository.ts',
                search: 'export interface AdminUserListRow {\n    id: UserId\n    name: string\n    email: string | null\n',
                replace:
                    'export interface AdminUserListRow {\n    id: UserId\n    name: string\n    email: string | null\n    phone: string | null\n',
            },
            {
                file: 'packages/backend/src/app/shared/user/user-repository.ts',
                search: '                email: users.email,\n                createdAt: users.createdAt,\n                role: users.role,\n',
                replace:
                    '                email: users.email,\n                phone: users.phone,\n                createdAt: users.createdAt,\n                role: users.role,\n',
            },
            {
                search: "                email: user.email ?? '',\n",
                replace:
                    "                email: user.email ?? '',\n                phone: user.phone,\n",
            },
        ],
        checks: {
            tsc: true,
            lint: true,
            // The unit spec alone: over HTTP the route's ResponseSchema refuses the undeclared key
            // too (strict outside production), but that needs PostgreSQL.
            unit: ['src/app/features/admin/admin-user-service.spec.ts'],
        },
        targets: [
            {
                file: 'src/app/features/admin/admin-user-service.spec.ts',
                name: 'a column the list does not name never reaches the answer',
            },
            {
                file: 'src/app/features/admin/admin-user-service.spec.ts',
                name: 'maps rows to the response shape',
            },
        ],
    },
    {
        id: 'revision-generated-update',
        category: 'optimistic lock',
        description:
            'the UPDATE of a resource generated by gen:resource drops its revision condition',
        file: GEN_RESOURCE,
        edits: [
            {
                search: 'async update(userId, id, revision, data, executor = db) {',
                replace: 'async update(userId, id, _revision, data, executor = db) {',
            },
            {
                search: '                    eq(${n.tableConst}.revision, revision), // a write from an older read changes nothing\n',
                replace: '',
            },
        ],
        generate: [GENERATED],
        checks: { tsc: true, lint: true, pg: [GENERATED_PG] },
        targets: [
            {
                file: GENERATED_PG,
                name: 'lets exactly one of two concurrent changes from the same read win',
            },
            {
                file: GENERATED_PG,
                name: 'refuses a change or a delete from an older read with 409, and keeps the row',
            },
        ],
    },
    {
        id: 'revision-generated-delete',
        category: 'optimistic lock',
        description:
            'the DELETE of a resource generated by gen:resource drops its revision condition',
        file: GEN_RESOURCE,
        edits: [
            {
                search: 'async delete(userId, id, revision) {',
                replace: 'async delete(userId, id, _revision) {',
            },
            {
                search: '                    eq(${n.tableConst}.revision, revision), // a delete from an older read removes nothing\n',
                replace: '',
            },
        ],
        generate: [GENERATED],
        checks: { tsc: true, lint: true, pg: [GENERATED_PG] },
        targets: [
            {
                file: GENERATED_PG,
                name: 'refuses a change or a delete from an older read with 409, and keeps the row',
            },
        ],
    },
]
