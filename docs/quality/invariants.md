# Карта інваріантів

Етап 6 плану [`code-quality-gaps.md`](./code-quality-gaps.md), розділ «P2. Карта інваріантів» (feat-484). Критичні бізнес-правила шаблону: для кожного названо механізм, що його тримає, символи, які його реалізують, тести, що його доводять, і мутанти з [`mutants.md`](./mutants.md), які його ламають.

## Як читати й змінювати

- Дані — [`scripts/invariants/map.mjs`](../../scripts/invariants/map.mjs); розділ нижче згенеровано з них командою `pnpm invariants:render`. Руками його не правити.
- Записи прив'язані до символів і назв тестів, а не до номерів рядків. Файли TypeScript і JavaScript читає парсер TypeScript, а не пошук тексту. Символ — експортована назва файлу (`export const|function|class|type`, `export { … }`, `export type { … }`, `default` — `export default`) або `outer.member` — властивість чи метод об'єктного літерала, до якого прив'язаний експортований `outer` (крізь `as const` / `satisfies`), член класу чи властивість об'єкта, який повертає фабрика; у міграції — ідентифікатор SQL. Назва тесту — заголовок виклику `it` / `test` (`it.each(…)(…)`, `it.concurrent` теж, `%s` параметризованого тесту як записано), не `.skip`, `.todo`, `.only`, `.fails` і не всередині `describe.skip`. Тести, які генератор пише в шаблонному рядку (`scripts/gen-resource.mjs`), позначені `template: true` і читаються з тексту шаблону.
- [`scripts/invariants.test.mjs`](../../scripts/invariants.test.mjs) входить у `make check` (`pnpm test:scripts`): падає, коли файл, символ, заголовок тесту чи id мутанта зникли, і коли цей документ розійшовся з даними. Повідомлення називає рядок карти.
- Рядок модуля (`module`) пропускається в проєкті без цього модуля, як і мутанти модуля.
- Перейменували функцію чи тест — оновіть рядок карти і `pnpm invariants:render`. Нове критичне правило — новий рядок; механізм обирати за ціною й надійністю, а не за рівнем (метрики «частка правил у типах і БД» немає навмисно).
- Інваріант без мутанта, але з достатнім інтеграційним тестом, теж записано: відсутність мутанта не блокує документування. Де мутант є, він має статус `KILLED` у [`mutants.md`](./mutants.md).

## Властивості (fast-check)

Розділ «P2. Property-based testing» того ж плану. [fast-check](https://fast-check.dev/) перевіряє чисті функції проти простої незалежної моделі в тесті (множина пар, `BigInt`, звичайна арифметика мілісекунд, повний список), а не проти коду продукту. Насіння фіксоване (`seed: 484`), кількість прогонів обмежена (`numRuns` 300–1000), мережі немає, тож прогін детермінований і триває долі секунди. Знайдений генератором крайовий випадок виправляється й закріплюється звичайним тестом поруч.

| Область                 | Тест                                                                                                                                                                                                                                                                                                 | Властивість                                                                                                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Пагінація               | [`keyset.property.spec.ts`](../../packages/backend/src/vendor/utils/db/keyset.property.spec.ts), [`session-page-cursor.property.spec.ts`](../../packages/backend/src/vendor/utils/session/session-page-cursor.property.spec.ts)                                                                      | курсор encode → decode повертає ті самі частини; курсор іншого списку чи версії не читається; будь-який текст — null або частини, без винятку; сторінки по порядку, без повторів і втрат; `isAfter` — порядок моделі                |
| Ідентифікатори й бренди | [`ids.property.spec.ts`](../../packages/backend/src/database/ids.property.spec.ts), [`brand-properties.test.js`](../../packages/shared/test/brand-properties.test.js)                                                                                                                                | будь-який рядок приймається або відхиляється (null, помилки схеми ArkType), без винятку; прийнятий — канонічний id у межах `bigint`; `of` кидає рівно там, де `parse` відмовляє                                                     |
| Дати й часові межі      | [`brand-properties.test.js`](../../packages/shared/test/brand-properties.test.js), [`mfa-properties.test.js`](../../packages/shared/test/mfa-properties.test.js), [`session-age.property.spec.ts`](../../packages/backend/src/vendor/utils/session/session-age.property.spec.ts)                     | TTL у секундах не коротший за мілісекунди; вікно свіжості MFA включно на межі, з допуском годинника; вікно відновлення; вік сесії рівно до межі SESSION_MAX_AGE_DAYS                                                                |
| Серіалізація            | [`mfa-properties.test.js`](../../packages/shared/test/mfa-properties.test.js), [`session-record.property.spec.ts`](../../packages/backend/src/vendor/utils/session/session-record.property.spec.ts), [`keyset.property.spec.ts`](../../packages/backend/src/vendor/utils/db/keyset.property.spec.ts) | стан автентифікації, запис сесії й курсор проходять round-trip без втрат; запис під чужим ключем — зниклий; будь-який рядок запису читається або відкидається без винятку                                                           |
| Дозволи                 | [`access-properties.test.js`](../../packages/shared/test/access-properties.test.js)                                                                                                                                                                                                                  | додати дозвіл ролі ніколи не забирає доступу й не змінює інших пар (логіка `roleHasPermission`, `isStaffRole` з внутрішнього `access/catalog-policy.ts` на згенерованому каталозі; публічні функції беруть лише `ROLE_DEFINITIONS`) |

Знайдене генератором: `encodeCursor` з порожнім списком частин робив курсор, який `decodeCursor` ніколи не читає. Тепер такий курсор не створюється (виняток), закріплено тестом «refuses to make a cursor without parts, which it could never read back» у [`keyset.spec.ts`](../../packages/backend/src/vendor/utils/db/keyset.spec.ts). Жоден список не передавав порожній ключ, тож у роботі це не проявлялося.

## Карта

<!-- invariants:begin (generated by scripts/invariants.mjs) -->

### 1. Чуже сповіщення не можна позначити прочитаним, ні одне, ні «усі до id»

- **Ідентифікатор:** `owner-notifications`
- **Механізм:** умова репозиторію: UPDATE з `user_id` власника в WHERE
- **Символи:** [`notificationRepository.markRead`](../../packages/backend/src/app/features/notifications/notification-repository.ts), [`notificationRepository.markAllUpTo`](../../packages/backend/src/app/features/notifications/notification-repository.ts)
- **Тести:**
    - [`notification-repository.pg.test.ts`](../../packages/backend/src/app/features/notifications/notification-repository.pg.test.ts): «markRead of another user's notification answers null and leaves it unread»
    - [`notification-repository.pg.test.ts`](../../packages/backend/src/app/features/notifications/notification-repository.pg.test.ts): «markAllUpTo marks every id <= upTo, older pages too, and none above»
- **Мутанти:** `owner-notification-mark-read`, `owner-notification-mark-all`

### 2. Чужа push-підписка недоступна: зміна й видалення за чужим id — як за відсутнім

- **Ідентифікатор:** `owner-push-subscriptions`
- **Модуль:** `push` (у проєкті без модуля рядок пропускається)
- **Механізм:** умова репозиторію: id і `user_id` власника в одному WHERE
- **Символи:** [`pushSubscriptionRepository.update`](../../packages/backend/src/app/features/push-subscriptions/push-subscription-repository.ts), [`pushSubscriptionRepository.delete`](../../packages/backend/src/app/features/push-subscriptions/push-subscription-repository.ts)
- **Тести:**
    - [`push-subscription-ownership.pg.test.ts`](../../packages/backend/src/app/features/push-subscriptions/push-subscription-ownership.pg.test.ts): «answers a foreign id like a missing one and leaks nothing»
    - [`push-subscription-ownership.pg.test.ts`](../../packages/backend/src/app/features/push-subscriptions/push-subscription-ownership.pg.test.ts): «DELETE /:id answers 404 for a foreign id and keeps the row»
- **Мутанти:** `owner-push-update`, `owner-push-delete`

### 3. Ресурс із `gen:resource` змінюється й видаляється лише власником і лише з ревізії, яку клієнт прочитав (409 для застарілої)

- **Ідентифікатор:** `generated-resource-owner-revision`
- **Механізм:** умова репозиторію: id + власник + `revision` в одному UPDATE/DELETE (шаблон генератора)
- **Символи:** [`renderFiles`](../../scripts/gen-resource.mjs)
- **Тести:**
    - [`gen-resource.test.mjs`](../../scripts/gen-resource.test.mjs): «guards every change and delete with the revision the client read»
    - [`gen-resource.mjs`](../../scripts/gen-resource.mjs): «lets exactly one of two concurrent changes from the same read win»
    - [`gen-resource.mjs`](../../scripts/gen-resource.mjs): «refuses a change or a delete from an older read with 409, and keeps the row»
- **Мутанти:** `revision-generated-update`, `revision-generated-delete`

### 4. Одноразовий токен (скидання пароля, підтвердження пошти, прив’язка) спрацьовує один раз, навіть у двох паралельних запитах

- **Ідентифікатор:** `one-time-token-single-use`
- **Механізм:** атомарна операція: `UPDATE … SET used_at WHERE used_at IS NULL AND expires_at > now()`, плюс перша перевірка `usedAt`
- **Символи:** [`createTokenRepository.markUsed`](../../packages/backend/src/app/shared/auth/token-repository.ts), [`findUsableToken`](../../packages/backend/src/app/shared/auth/one-time-token.ts)
- **Тести:**
    - [`one-time-token-race.pg.test.ts`](../../packages/backend/src/app/features/auth/one-time-token-race.pg.test.ts): «lets exactly one of two concurrent resets with one token win»
    - [`one-time-token-race.pg.test.ts`](../../packages/backend/src/app/features/auth/one-time-token-race.pg.test.ts): «lets exactly one of two concurrent verifications win»
    - [`one-time-token-race.pg.test.ts`](../../packages/backend/src/app/features/auth/one-time-token-race.pg.test.ts): «refuses a token that was already used»
    - [`one-time-token.spec.ts`](../../packages/backend/src/app/shared/auth/one-time-token.spec.ts): «answers `used` for a used token and burns nothing»
- **Мутанти:** `token-mark-used-twice`, `token-first-look-ignores-used`

### 5. Токен позначається використаним разом із дією, яку він дозволяє: збій після запису відкочує і дію, і токен

- **Ідентифікатор:** `one-time-token-atomic-effect`
- **Механізм:** транзакція: `markUsed` і дія в одній транзакції `runTokenTransaction`
- **Символи:** [`runTokenTransaction`](../../packages/backend/src/app/shared/auth/one-time-token.ts)
- **Тести:**
    - [`one-time-token.spec.ts`](../../packages/backend/src/app/shared/auth/one-time-token.spec.ts): «locks, consumes, applies and retires the other tokens in that order, in one transaction»
    - [`one-time-token-race.pg.test.ts`](../../packages/backend/src/app/features/auth/one-time-token-race.pg.test.ts): «rolls the password and the token back when the request fails after the write»
- **Мутанти:** `tx-token-consumed-outside`

### 6. Зміна пароля відкликає інші сесії користувача; сесія з попереднім `session_token` більше не входить

- **Ідентифікатор:** `password-change-revokes-sessions`
- **Механізм:** умова репозиторію (новий `session_token` у тому ж UPDATE, що й пароль, за умови поточного токена) + перевірка токена на кожен запит
- **Символи:** [`userRepository.changePasswordIfCurrent`](../../packages/backend/src/app/shared/user/user-repository.ts), [`assertSessionTokenCurrent`](../../packages/backend/src/vendor/utils/session/session-token-check.ts)
- **Тести:**
    - [`session-revocation-http.pg.test.ts`](../../packages/backend/src/app/features/auth/session-revocation-http.pg.test.ts): «revokes the other sessions and the old cookie, and renews the caller»
    - [`session-revocation-http.pg.test.ts`](../../packages/backend/src/app/features/auth/session-revocation-http.pg.test.ts): «lets exactly one of two concurrent changes win»
    - [`ws-session-auth.spec.ts`](../../packages/backend/src/app/realtime/ws-session-auth.spec.ts): «missing when the sessionToken was rotated, though the session record exists»
- **Мутанти:** немає (доказ — тести вище)

### 7. Новий пароль і відкликання відкритих посилань скидання фіксуються разом: збій відкликання відкочує зміну пароля

- **Ідентифікатор:** `password-change-retires-reset-links`
- **Механізм:** транзакція: одна `withTransaction` у `authService.changePassword`
- **Символи:** [`authService.changePassword`](../../packages/backend/src/app/features/auth/auth-service.ts)
- **Тести:**
    - [`reauth-and-reset-links.pg.test.ts`](../../packages/backend/src/app/features/auth/reauth-and-reset-links.pg.test.ts): «change-password retires the pending reset links»
    - [`reauth-and-reset-links.pg.test.ts`](../../packages/backend/src/app/features/auth/reauth-and-reset-links.pg.test.ts): «a failure retiring the links rolls the password change back»
- **Мутанти:** `tx-split-change-password`

### 8. Запис журналу аудиту не змінюється: UPDATE заборонено, DELETE дозволено (ретеншн)

- **Ідентифікатор:** `audit-events-append-only`
- **Механізм:** тригер БД `audit_events_no_update` (BEFORE UPDATE)
- **Символи:** [`audit_events_no_update`](../../packages/backend/src/drizzle/migrations/20261017193054_init/migration.sql)
- **Тести:**
    - [`audit-events-schema.pg.test.ts`](../../packages/backend/src/database/audit-events-schema.pg.test.ts): «refuses an UPDATE of a row with the trigger error»
    - [`audit-events-schema.pg.test.ts`](../../packages/backend/src/database/audit-events-schema.pg.test.ts): «lets a DELETE through»
- **Мутанти:** немає (доказ — тести вище)

### 9. Зміна ролі і її запис в аудиті фіксуються разом або не фіксуються взагалі

- **Ідентифікатор:** `role-change-audited-atomically`
- **Механізм:** транзакція: `updateRole` і `auditService.record` в одній транзакції
- **Символи:** [`roleAssignmentService.assign`](../../packages/backend/src/app/shared/user/role-assignment-service.ts)
- **Тести:**
    - [`role-assignment-service.pg.test.ts`](../../packages/backend/src/app/shared/user/role-assignment-service.pg.test.ts): «changes the role and writes one event in the same transaction»
    - [`role-assignment-service.pg.test.ts`](../../packages/backend/src/app/shared/user/role-assignment-service.pg.test.ts): «rolls the role back when the event cannot be written»
- **Мутанти:** немає (доказ — тести вище)

### 10. Останній адміністратор не втрачає роль, навіть коли двох останніх понижують паралельно

- **Ідентифікатор:** `last-admin-keeps-role`
- **Механізм:** транзакція: advisory lock на всі зміни ролей, потім підрахунок адміністраторів під ним
- **Символи:** [`roleAssignmentService.assign`](../../packages/backend/src/app/shared/user/role-assignment-service.ts), [`userRepository.lockRoleChanges`](../../packages/backend/src/app/shared/user/user-repository.ts), [`userRepository.countByRole`](../../packages/backend/src/app/shared/user/user-repository.ts)
- **Тести:**
    - [`role-assignment-service.pg.test.ts`](../../packages/backend/src/app/shared/user/role-assignment-service.pg.test.ts): «of two parallel lowerings of the last two admins, exactly one succeeds»
- **Мутанти:** немає (доказ — тести вище)

### 11. Роль персоналу має лише акаунт із підтвердженою поштою

- **Ідентифікатор:** `staff-role-verified-email`
- **Механізм:** обмеження БД `users_staff_role_verified_email` (CHECK) + перевірка сервісу (409 `identity_unverified`)
- **Символи:** [`users_staff_role_verified_email`](../../packages/backend/src/drizzle/migrations/20261017193054_init/migration.sql), [`roleAssignmentService.assign`](../../packages/backend/src/app/shared/user/role-assignment-service.ts)
- **Тести:**
    - [`users-role-schema.pg.test.ts`](../../packages/backend/src/database/users-role-schema.pg.test.ts): «refuses to drop the verification of a staff account»
    - [`admin-user-role-http.pg.test.ts`](../../packages/backend/src/app/features/admin/admin-user-role-http.pg.test.ts): «answers 409 identity_unverified, 404, 400 and 422 with the canonical bodies»
- **Мутанти:** немає (доказ — тести вище)

### 12. Роль змінює лише той, чия роль делегує і стару, і нову роль цілі; свою роль змінити не можна

- **Ідентифікатор:** `role-delegation-policy`
- **Механізм:** чиста функція каталогу ролей + перевірка під блокуванням рядка актора
- **Символи:** [`canAssignRole`](../../packages/shared/src/access/index.ts), [`roleAssignmentService.assign`](../../packages/backend/src/app/shared/user/role-assignment-service.ts)
- **Тести:**
    - [`access.test.js`](../../packages/shared/test/access.test.js): «canAssignRole follows the delegation table for every transition»
    - [`role-assignment-service.pg.test.ts`](../../packages/backend/src/app/shared/user/role-assignment-service.pg.test.ts): «refuses an actor its own role and a role without users.roles.assign»
- **Мутанти:** немає (доказ — тести вище)

### 13. Кожен маршрут, що змінює дані, — веб-маршрут: `session_web`, одразу за ним `csrf_guard`

- **Ідентифікатор:** `csrf-on-web-routes`
- **Механізм:** middleware `csrf_guard`, перевірка всієї таблиці маршрутів у тесті
- **Символи:** [`default`](../../packages/backend/src/app/http/csrf-guard.ts), [`authenticatedGroup`](../../packages/backend/src/app/http/contract-route.ts)
- **Тести:**
    - [`web-and-api-routes.spec.ts`](../../packages/backend/src/app/http/web-and-api-routes.spec.ts): «every route with session_web also has csrf_guard right after it»
    - [`web-and-api-routes.spec.ts`](../../packages/backend/src/app/http/web-and-api-routes.spec.ts): «every route that changes data is a web route»
    - [`web-and-api-routes.spec.ts`](../../packages/backend/src/app/http/web-and-api-routes.spec.ts): «gets 403 token_mismatch from csrf_guard on POST, even from an allowed origin»
- **Мутанти:** `route-csrf-avatar`, `route-csrf-notifications`

### 14. Кожен маршрут адмінки вимагає рівно один дозвіл `can:<permission>`, роль читається з БД на кожен запит

- **Ідентифікатор:** `permission-per-admin-route`
- **Механізм:** middleware `can:<permission>` (`permissionGuard`), перевірка таблиці маршрутів
- **Символи:** [`permissionGuard`](../../packages/backend/src/app/http/permission-guard.ts), [`adminRoutes`](../../packages/backend/src/app/features/admin/routes.ts), [`roleHasPermission`](../../packages/shared/src/access/index.ts)
- **Тести:**
    - [`route-permissions.spec.ts`](../../packages/backend/src/app/http/route-permissions.spec.ts): «every one runs session_web, csrf_guard, auth_guard, then exactly one can:»
    - [`permission-guard.spec.ts`](../../packages/backend/src/app/http/permission-guard.spec.ts): «a role without the permission keeps the canonical 403 without a reason»
    - [`access-properties.test.js`](../../packages/shared/test/access-properties.test.js): «adding a permission to a role never takes access away»
- **Мутанти:** `route-permission-mfa-reset`

### 15. Вхід за паролем в акаунт із другим фактором (TOTP або passkey) дає квиток другого кроку, не сесію

- **Ідентифікатор:** `mfa-second-step`
- **Механізм:** перевірка сервісу входу перед створенням сесії
- **Символи:** [`startSecondStepIfRequired`](../../packages/backend/src/app/features/mfa/mfa-sign-in-service.ts)
- **Тести:**
    - [`mfa-sign-in-http.pg.test.ts`](../../packages/backend/src/app/features/mfa/mfa-sign-in-http.pg.test.ts): «the password opens a ticket, not a session; the right code signs in at level 2»
- **Мутанти:** `mfa-second-step-totp-only`

### 16. Поки MFA_REQUIRED_FOR_STAFF увімкнено, дозвіл персоналу діє лише з другим фактором і свіжою сесією рівня 2

- **Ідентифікатор:** `staff-mfa-session`
- **Механізм:** middleware `can:<permission>` + чиста перевірка стану сесії
- **Символи:** [`permissionGuard`](../../packages/backend/src/app/http/permission-guard.ts), [`staffSessionMeets`](../../packages/backend/src/app/shared/auth/mfa/staff-policy.ts)
- **Тести:**
    - [`permission-guard.spec.ts`](../../packages/backend/src/app/http/permission-guard.spec.ts): «an enrolled admin with %s: 403 mfa_session_required»
    - [`permission-guard.spec.ts`](../../packages/backend/src/app/http/permission-guard.spec.ts): «an admin without TOTP or a passkey: 403 mfa_required»
- **Мутанти:** `mfa-staff-session-freshness`

### 17. Хеш пароля, `session_token`, телефон та інші неоголошені колонки не потрапляють у відповідь

- **Ідентифікатор:** `private-fields-never-answered`
- **Механізм:** трансформер зі списком полів (колонка, якої немає у списку, не проходить) + ResponseSchema маршруту
- **Символи:** [`initUserTransformer`](../../packages/backend/src/app/features/main/init-user-transformer.ts), [`adminUserService.listUsers`](../../packages/backend/src/app/features/admin/admin-user-service.ts)
- **Тести:**
    - [`init-user-transformer.spec.ts`](../../packages/backend/src/app/features/main/init-user-transformer.spec.ts): «a column it does not list never reaches the answer»
    - [`admin-user-service.spec.ts`](../../packages/backend/src/app/features/admin/admin-user-service.spec.ts): «a column the list does not name never reaches the answer»
- **Мутанти:** `private-field-init-user`, `private-field-admin-user-phone`

### 18. Одна адреса пошти — один акаунт, без огляду на регістр, і в паралельних реєстраціях теж

- **Ідентифікатор:** `email-unique`
- **Механізм:** обмеження БД: унікальний індекс `users_email_unique_non_null_idx` на `LOWER(email)`; сервіс розпізнає порушення
- **Символи:** [`users_email_unique_non_null_idx`](../../packages/backend/src/drizzle/migrations/20261017193054_init/migration.sql), [`isUniqueViolation`](../../packages/backend/src/database/db-errors.ts)
- **Тести:**
    - [`register-race.pg.test.ts`](../../packages/backend/src/app/features/auth/register-race.pg.test.ts): «strict: both answer the generic message, one user is created»
    - [`register-race.pg.test.ts`](../../packages/backend/src/app/features/auth/register-race.pg.test.ts): «non-strict: the winner signs in, the loser answers the generic message»
- **Мутанти:** немає (доказ — тести вище)

### 19. Сесія живе не довше за SESSION_MAX_AGE_DAYS від створення, а запис іншої сесії чи токена під її ключем вважається зниклим

- **Ідентифікатор:** `session-record-bound`
- **Механізм:** чисті функції читання запису сесії: перевірка віку й ключа на кожному читанні
- **Символи:** [`isPastMaxAge`](../../packages/backend/src/vendor/utils/session/session-age.ts), [`decodeSessionRecordAt`](../../packages/backend/src/vendor/utils/session/session-record.ts)
- **Тести:**
    - [`redis-session-storage.spec.ts`](../../packages/backend/src/vendor/utils/session/redis-session-storage.spec.ts): «getSession deletes a record past its maximum age only while it is unchanged, with its member»
    - [`redis-session-storage.spec.ts`](../../packages/backend/src/vendor/utils/session/redis-session-storage.spec.ts): «readStoredSession answers null for %s»
    - [`session-record.property.spec.ts`](../../packages/backend/src/vendor/utils/session/session-record.property.spec.ts): «a stored session reads back as it was written»
- **Мутанти:** немає (доказ — тести вище)

### 20. Курсор сторінки читає лише список, що його видав; сторінки не перетинаються й не гублять рядків

- **Ідентифікатор:** `cursor-bound-to-list`
- **Механізм:** чиста функція: тег і версія списку в курсорі, канонічний base64url; сторінка `limit + 1`
- **Символи:** [`decodeCursor`](../../packages/backend/src/vendor/utils/db/keyset.ts), [`takePage`](../../packages/backend/src/vendor/utils/db/keyset.ts)
- **Тести:**
    - [`keyset.spec.ts`](../../packages/backend/src/vendor/utils/db/keyset.spec.ts): «refuses a cursor of another list, though its parts would parse»
    - [`keyset.property.spec.ts`](../../packages/backend/src/vendor/utils/db/keyset.property.spec.ts): «pages a list in order, with no row twice and none lost»
- **Мутанти:** немає (доказ — тести вище)

<!-- invariants:end -->
