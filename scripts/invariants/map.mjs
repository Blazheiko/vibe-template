// The invariant map (docs/quality/code-quality-gaps.md, "P2. Карта інваріантів"): the critical
// business rules of the template, each with the mechanism that holds it, the symbols that
// implement it and the tests that prove it. Rendered into docs/quality/invariants.md by
// `pnpm invariants:render`; scripts/invariants.test.mjs (in `make check`) fails on a row whose
// file, symbol, test or mutant no longer exists.
//
// A row:
// - `id`: stable, kebab-case;
// - `invariant`, `mechanism`: one line each, in Ukrainian like the plan;
// - `module`: the optional module (modules/<name>) its files belong to, if any: a project made
//   without it (new-project, base profile) skips the row, like the mutants of that module;
// - `symbols`: `{ file, name }` from the repository root. `name` is an exported declaration
//   (`export const|function|class|interface|type name`, `export { name }`), `default` for
//   `export default`, `outer.member` for a member of an exported object or factory
//   (`userRepository.countByRole`: a property or method of the object literal it is bound to, a
//   class member, or a property of the object a factory returns), or, in a `.sql` file, an
//   identifier of the migration;
// - `tests`: `{ file, name }`: `name` is the title of a test that runs in that file, as written
//   (`%s` of a parametrized title included): the first string argument of `it` / `test`, not
//   `.skip`, `.todo`, `.only` or inside a skipped `describe`. `template: true` marks a test the
//   generator writes in a template literal (scripts/gen-resource.mjs), read from that text;
// - `mutants`: ids of scripts/mutants/catalogue.mjs that break this rule (may be empty: an
//   integration test without a mutant is enough to record the rule).

const NOTIFICATIONS_REPO =
    'packages/backend/src/app/features/notifications/notification-repository.ts'
const NOTIFICATIONS_PG =
    'packages/backend/src/app/features/notifications/notification-repository.pg.test.ts'
const PUSH_REPO =
    'packages/backend/src/app/features/push-subscriptions/push-subscription-repository.ts'
const PUSH_PG =
    'packages/backend/src/app/features/push-subscriptions/push-subscription-ownership.pg.test.ts'
const TOKEN_REPO = 'packages/backend/src/app/shared/auth/token-repository.ts'
const ONE_TIME_TOKEN = 'packages/backend/src/app/shared/auth/one-time-token.ts'
const ONE_TIME_TOKEN_SPEC = 'packages/backend/src/app/shared/auth/one-time-token.spec.ts'
const TOKEN_RACE = 'packages/backend/src/app/features/auth/one-time-token-race.pg.test.ts'
const USER_REPO = 'packages/backend/src/app/shared/user/user-repository.ts'
const AUTH_SERVICE = 'packages/backend/src/app/features/auth/auth-service.ts'
const ROLE_SERVICE = 'packages/backend/src/app/shared/user/role-assignment-service.ts'
const ROLE_PG = 'packages/backend/src/app/shared/user/role-assignment-service.pg.test.ts'
const INIT_MIGRATION = 'packages/backend/src/drizzle/migrations/20261017193054_init/migration.sql'
const ROUTES_SPEC = 'packages/backend/src/app/http/web-and-api-routes.spec.ts'
const PERMISSIONS_SPEC = 'packages/backend/src/app/http/route-permissions.spec.ts'
const ACCESS = 'packages/shared/src/access/index.ts'
const SESSION_STORAGE_SPEC =
    'packages/backend/src/vendor/utils/session/redis-session-storage.spec.ts'
const KEYSET = 'packages/backend/src/vendor/utils/db/keyset.ts'

/** @type {readonly import('../invariants.mjs').Invariant[]} */
export const INVARIANTS = [
    {
        id: 'owner-notifications',
        invariant: 'Чуже сповіщення не можна позначити прочитаним, ні одне, ні «усі до id»',
        mechanism: 'умова репозиторію: UPDATE з `user_id` власника в WHERE',
        symbols: [
            { file: NOTIFICATIONS_REPO, name: 'notificationRepository.markRead' },
            { file: NOTIFICATIONS_REPO, name: 'notificationRepository.markAllUpTo' },
        ],
        tests: [
            {
                file: NOTIFICATIONS_PG,
                name: "markRead of another user's notification answers null and leaves it unread",
            },
            {
                file: NOTIFICATIONS_PG,
                name: 'markAllUpTo marks every id <= upTo, older pages too, and none above',
            },
        ],
        mutants: ['owner-notification-mark-read', 'owner-notification-mark-all'],
    },
    {
        id: 'owner-push-subscriptions',
        invariant: 'Чужа push-підписка недоступна: зміна й видалення за чужим id — як за відсутнім',
        mechanism: 'умова репозиторію: id і `user_id` власника в одному WHERE',
        module: 'push',
        symbols: [
            { file: PUSH_REPO, name: 'pushSubscriptionRepository.update' },
            { file: PUSH_REPO, name: 'pushSubscriptionRepository.delete' },
        ],
        tests: [
            { file: PUSH_PG, name: 'answers a foreign id like a missing one and leaks nothing' },
            { file: PUSH_PG, name: 'DELETE /:id answers 404 for a foreign id and keeps the row' },
        ],
        mutants: ['owner-push-update', 'owner-push-delete'],
    },
    {
        id: 'generated-resource-owner-revision',
        invariant:
            'Ресурс із `gen:resource` змінюється й видаляється лише власником і лише з ревізії, яку клієнт прочитав (409 для застарілої)',
        mechanism:
            'умова репозиторію: id + власник + `revision` в одному UPDATE/DELETE (шаблон генератора)',
        symbols: [{ file: 'scripts/gen-resource.mjs', name: 'renderFiles' }],
        tests: [
            {
                file: 'scripts/gen-resource.test.mjs',
                name: 'guards every change and delete with the revision the client read',
            },
            // The PG test the generator writes into the generated feature.
            {
                file: 'scripts/gen-resource.mjs',
                name: 'lets exactly one of two concurrent changes from the same read win',
                template: true,
            },
            {
                file: 'scripts/gen-resource.mjs',
                name: 'refuses a change or a delete from an older read with 409, and keeps the row',
                template: true,
            },
        ],
        mutants: ['revision-generated-update', 'revision-generated-delete'],
    },
    {
        id: 'one-time-token-single-use',
        invariant:
            'Одноразовий токен (скидання пароля, підтвердження пошти, прив’язка) спрацьовує один раз, навіть у двох паралельних запитах',
        mechanism:
            'атомарна операція: `UPDATE … SET used_at WHERE used_at IS NULL AND expires_at > now()`, плюс перша перевірка `usedAt`',
        symbols: [
            { file: TOKEN_REPO, name: 'createTokenRepository.markUsed' },
            { file: ONE_TIME_TOKEN, name: 'findUsableToken' },
        ],
        tests: [
            {
                file: TOKEN_RACE,
                name: 'lets exactly one of two concurrent resets with one token win',
            },
            { file: TOKEN_RACE, name: 'lets exactly one of two concurrent verifications win' },
            { file: TOKEN_RACE, name: 'refuses a token that was already used' },
            {
                file: ONE_TIME_TOKEN_SPEC,
                name: 'answers `used` for a used token and burns nothing',
            },
        ],
        mutants: ['token-mark-used-twice', 'token-first-look-ignores-used'],
    },
    {
        id: 'one-time-token-atomic-effect',
        invariant:
            'Токен позначається використаним разом із дією, яку він дозволяє: збій після запису відкочує і дію, і токен',
        mechanism: 'транзакція: `markUsed` і дія в одній транзакції `runTokenTransaction`',
        symbols: [{ file: ONE_TIME_TOKEN, name: 'runTokenTransaction' }],
        tests: [
            {
                file: ONE_TIME_TOKEN_SPEC,
                name: 'locks, consumes, applies and retires the other tokens in that order, in one transaction',
            },
            {
                file: TOKEN_RACE,
                name: 'rolls the password and the token back when the request fails after the write',
            },
        ],
        mutants: ['tx-token-consumed-outside'],
    },
    {
        id: 'password-change-revokes-sessions',
        invariant:
            'Зміна пароля відкликає інші сесії користувача; сесія з попереднім `session_token` більше не входить',
        mechanism:
            'умова репозиторію (новий `session_token` у тому ж UPDATE, що й пароль, за умови поточного токена) + перевірка токена на кожен запит',
        symbols: [
            { file: USER_REPO, name: 'userRepository.changePasswordIfCurrent' },
            {
                file: 'packages/backend/src/vendor/utils/session/session-token-check.ts',
                name: 'assertSessionTokenCurrent',
            },
        ],
        tests: [
            {
                file: 'packages/backend/src/app/features/auth/session-revocation-http.pg.test.ts',
                name: 'revokes the other sessions and the old cookie, and renews the caller',
            },
            {
                file: 'packages/backend/src/app/features/auth/session-revocation-http.pg.test.ts',
                name: 'lets exactly one of two concurrent changes win',
            },
            {
                file: 'packages/backend/src/app/realtime/ws-session-auth.spec.ts',
                name: 'missing when the sessionToken was rotated, though the session record exists',
            },
        ],
        mutants: [],
    },
    {
        id: 'password-change-retires-reset-links',
        invariant:
            'Новий пароль і відкликання відкритих посилань скидання фіксуються разом: збій відкликання відкочує зміну пароля',
        mechanism: 'транзакція: одна `withTransaction` у `authService.changePassword`',
        symbols: [{ file: AUTH_SERVICE, name: 'authService.changePassword' }],
        tests: [
            {
                file: 'packages/backend/src/app/features/auth/reauth-and-reset-links.pg.test.ts',
                name: 'change-password retires the pending reset links',
            },
            {
                file: 'packages/backend/src/app/features/auth/reauth-and-reset-links.pg.test.ts',
                name: 'a failure retiring the links rolls the password change back',
            },
        ],
        mutants: ['tx-split-change-password'],
    },
    {
        id: 'audit-events-append-only',
        invariant:
            'Запис журналу аудиту не змінюється: UPDATE заборонено, DELETE дозволено (ретеншн)',
        mechanism: 'тригер БД `audit_events_no_update` (BEFORE UPDATE)',
        symbols: [{ file: INIT_MIGRATION, name: 'audit_events_no_update' }],
        tests: [
            {
                file: 'packages/backend/src/database/audit-events-schema.pg.test.ts',
                name: 'refuses an UPDATE of a row with the trigger error',
            },
            {
                file: 'packages/backend/src/database/audit-events-schema.pg.test.ts',
                name: 'lets a DELETE through',
            },
        ],
        mutants: [],
    },
    {
        id: 'role-change-audited-atomically',
        invariant: 'Зміна ролі і її запис в аудиті фіксуються разом або не фіксуються взагалі',
        mechanism: 'транзакція: `updateRole` і `auditService.record` в одній транзакції',
        symbols: [{ file: ROLE_SERVICE, name: 'roleAssignmentService.assign' }],
        tests: [
            {
                file: ROLE_PG,
                name: 'changes the role and writes one event in the same transaction',
            },
            { file: ROLE_PG, name: 'rolls the role back when the event cannot be written' },
        ],
        mutants: [],
    },
    {
        id: 'last-admin-keeps-role',
        invariant:
            'Останній адміністратор не втрачає роль, навіть коли двох останніх понижують паралельно',
        mechanism:
            'транзакція: advisory lock на всі зміни ролей, потім підрахунок адміністраторів під ним',
        symbols: [
            { file: ROLE_SERVICE, name: 'roleAssignmentService.assign' },
            { file: USER_REPO, name: 'userRepository.lockRoleChanges' },
            { file: USER_REPO, name: 'userRepository.countByRole' },
        ],
        tests: [
            {
                file: ROLE_PG,
                name: 'of two parallel lowerings of the last two admins, exactly one succeeds',
            },
        ],
        mutants: [],
    },
    {
        id: 'staff-role-verified-email',
        invariant: 'Роль персоналу має лише акаунт із підтвердженою поштою',
        mechanism:
            'обмеження БД `users_staff_role_verified_email` (CHECK) + перевірка сервісу (409 `identity_unverified`)',
        symbols: [
            { file: INIT_MIGRATION, name: 'users_staff_role_verified_email' },
            { file: ROLE_SERVICE, name: 'roleAssignmentService.assign' },
        ],
        tests: [
            {
                file: 'packages/backend/src/database/users-role-schema.pg.test.ts',
                name: 'refuses to drop the verification of a staff account',
            },
            {
                file: 'packages/backend/src/app/features/admin/admin-user-role-http.pg.test.ts',
                name: 'answers 409 identity_unverified, 404, 400 and 422 with the canonical bodies',
            },
        ],
        mutants: [],
    },
    {
        id: 'role-delegation-policy',
        invariant:
            'Роль змінює лише той, чия роль делегує і стару, і нову роль цілі; свою роль змінити не можна',
        mechanism: 'чиста функція каталогу ролей + перевірка під блокуванням рядка актора',
        symbols: [
            { file: ACCESS, name: 'canAssignRole' },
            { file: ROLE_SERVICE, name: 'roleAssignmentService.assign' },
        ],
        tests: [
            {
                file: 'packages/shared/test/access.test.js',
                name: 'canAssignRole follows the delegation table for every transition',
            },
            {
                file: ROLE_PG,
                name: 'refuses an actor its own role and a role without users.roles.assign',
            },
        ],
        mutants: [],
    },
    {
        id: 'csrf-on-web-routes',
        invariant:
            'Кожен маршрут, що змінює дані, — веб-маршрут: `session_web`, одразу за ним `csrf_guard`',
        mechanism: 'middleware `csrf_guard`, перевірка всієї таблиці маршрутів у тесті',
        symbols: [
            { file: 'packages/backend/src/app/http/csrf-guard.ts', name: 'default' },
            { file: 'packages/backend/src/app/http/contract-route.ts', name: 'authenticatedGroup' },
        ],
        tests: [
            {
                file: ROUTES_SPEC,
                name: 'every route with session_web also has csrf_guard right after it',
            },
            { file: ROUTES_SPEC, name: 'every route that changes data is a web route' },
            {
                file: ROUTES_SPEC,
                name: 'gets 403 token_mismatch from csrf_guard on POST, even from an allowed origin',
            },
        ],
        mutants: ['route-csrf-avatar', 'route-csrf-notifications'],
    },
    {
        id: 'permission-per-admin-route',
        invariant:
            'Кожен маршрут адмінки вимагає рівно один дозвіл `can:<permission>`, роль читається з БД на кожен запит',
        mechanism: 'middleware `can:<permission>` (`permissionGuard`), перевірка таблиці маршрутів',
        symbols: [
            { file: 'packages/backend/src/app/http/permission-guard.ts', name: 'permissionGuard' },
            { file: 'packages/backend/src/app/features/admin/routes.ts', name: 'adminRoutes' },
            { file: ACCESS, name: 'roleHasPermission' },
        ],
        tests: [
            {
                file: PERMISSIONS_SPEC,
                name: 'every one runs session_web, csrf_guard, auth_guard, then exactly one can:',
            },
            {
                file: 'packages/backend/src/app/http/permission-guard.spec.ts',
                name: 'a role without the permission keeps the canonical 403 without a reason',
            },
            {
                file: 'packages/shared/test/access-properties.test.js',
                name: 'adding a permission to a role never takes access away',
            },
        ],
        mutants: ['route-permission-mfa-reset'],
    },
    {
        id: 'mfa-second-step',
        invariant:
            'Вхід за паролем в акаунт із другим фактором (TOTP або passkey) дає квиток другого кроку, не сесію',
        mechanism: 'перевірка сервісу входу перед створенням сесії',
        symbols: [
            {
                file: 'packages/backend/src/app/features/mfa/mfa-sign-in-service.ts',
                name: 'startSecondStepIfRequired',
            },
        ],
        tests: [
            {
                file: 'packages/backend/src/app/features/mfa/mfa-sign-in-http.pg.test.ts',
                name: 'the password opens a ticket, not a session; the right code signs in at level 2',
            },
        ],
        mutants: ['mfa-second-step-totp-only'],
    },
    {
        id: 'staff-mfa-session',
        invariant:
            'Поки MFA_REQUIRED_FOR_STAFF увімкнено, дозвіл персоналу діє лише з другим фактором і свіжою сесією рівня 2',
        mechanism: 'middleware `can:<permission>` + чиста перевірка стану сесії',
        symbols: [
            { file: 'packages/backend/src/app/http/permission-guard.ts', name: 'permissionGuard' },
            {
                file: 'packages/backend/src/app/shared/auth/mfa/staff-policy.ts',
                name: 'staffSessionMeets',
            },
        ],
        tests: [
            {
                file: 'packages/backend/src/app/http/permission-guard.spec.ts',
                name: 'an enrolled admin with %s: 403 mfa_session_required',
            },
            {
                file: 'packages/backend/src/app/http/permission-guard.spec.ts',
                name: 'an admin without TOTP or a passkey: 403 mfa_required',
            },
        ],
        mutants: ['mfa-staff-session-freshness'],
    },
    {
        id: 'private-fields-never-answered',
        invariant:
            'Хеш пароля, `session_token`, телефон та інші неоголошені колонки не потрапляють у відповідь',
        mechanism:
            'трансформер зі списком полів (колонка, якої немає у списку, не проходить) + ResponseSchema маршруту',
        symbols: [
            {
                file: 'packages/backend/src/app/features/main/init-user-transformer.ts',
                name: 'initUserTransformer',
            },
            {
                file: 'packages/backend/src/app/features/admin/admin-user-service.ts',
                name: 'adminUserService.listUsers',
            },
        ],
        tests: [
            {
                file: 'packages/backend/src/app/features/main/init-user-transformer.spec.ts',
                name: 'a column it does not list never reaches the answer',
            },
            {
                file: 'packages/backend/src/app/features/admin/admin-user-service.spec.ts',
                name: 'a column the list does not name never reaches the answer',
            },
        ],
        mutants: ['private-field-init-user', 'private-field-admin-user-phone'],
    },
    {
        id: 'email-unique',
        invariant:
            'Одна адреса пошти — один акаунт, без огляду на регістр, і в паралельних реєстраціях теж',
        mechanism:
            'обмеження БД: унікальний індекс `users_email_unique_non_null_idx` на `LOWER(email)`; сервіс розпізнає порушення',
        symbols: [
            { file: INIT_MIGRATION, name: 'users_email_unique_non_null_idx' },
            { file: 'packages/backend/src/database/db-errors.ts', name: 'isUniqueViolation' },
        ],
        tests: [
            {
                file: 'packages/backend/src/app/features/auth/register-race.pg.test.ts',
                name: 'strict: both answer the generic message, one user is created',
            },
            {
                file: 'packages/backend/src/app/features/auth/register-race.pg.test.ts',
                name: 'non-strict: the winner signs in, the loser answers the generic message',
            },
        ],
        mutants: [],
    },
    {
        id: 'session-record-bound',
        invariant:
            'Сесія живе не довше за SESSION_MAX_AGE_DAYS від створення, а запис іншої сесії чи токена під її ключем вважається зниклим',
        mechanism: 'чисті функції читання запису сесії: перевірка віку й ключа на кожному читанні',
        symbols: [
            {
                file: 'packages/backend/src/vendor/utils/session/session-age.ts',
                name: 'isPastMaxAge',
            },
            {
                file: 'packages/backend/src/vendor/utils/session/session-record.ts',
                name: 'decodeSessionRecordAt',
            },
        ],
        tests: [
            {
                file: SESSION_STORAGE_SPEC,
                name: 'getSession deletes a record past its maximum age only while it is unchanged, with its member',
            },
            { file: SESSION_STORAGE_SPEC, name: 'readStoredSession answers null for %s' },
            {
                file: 'packages/backend/src/vendor/utils/session/session-record.property.spec.ts',
                name: 'a stored session reads back as it was written',
            },
        ],
        mutants: [],
    },
    {
        id: 'cursor-bound-to-list',
        invariant:
            'Курсор сторінки читає лише список, що його видав; сторінки не перетинаються й не гублять рядків',
        mechanism:
            'чиста функція: тег і версія списку в курсорі, канонічний base64url; сторінка `limit + 1`',
        symbols: [
            { file: KEYSET, name: 'decodeCursor' },
            { file: KEYSET, name: 'takePage' },
        ],
        tests: [
            {
                file: 'packages/backend/src/vendor/utils/db/keyset.spec.ts',
                name: 'refuses a cursor of another list, though its parts would parse',
            },
            {
                file: 'packages/backend/src/vendor/utils/db/keyset.property.spec.ts',
                name: 'pages a list in order, with no row twice and none lost',
            },
        ],
        mutants: [],
    },
]
