# Ф5: будівельні блоки бекенду — task list

**Статус:** чернетка (2026-12-12), дев'ята редакція після восьми рев'ю; записів у `feature_list.json`
ще немає. Номери `feat-445…450` — кандидати (останній зайнятий — `feat-444`), реєструються перед
стартом кожної фічі. План і обґрунтування — розділ «Ф5» у
[`template-simplification-plan.md`](./template-simplification-plan.md); тут порядок робіт, контракти,
рішення, що уточнюють план, і критерії готовності. Шляхи й кількості — на момент написання, шукати
за змістом.

## Що змінено відносно плану

- Ф5 розбито на п'ять фіч + одну опційну. Порядок: **фабрики (445) → коди помилок (446) →
  пагінація (447) → черга (448) → листи через чергу (449) → OpenAPI (450, опційно)**. Коди помилок
  ідуть перед пагінацією: `invalid_cursor` одразу потрапляє в каталог, і шість маршрутів списків не
  правляться двічі.
- **Відкрите рішення 3 закрито: черга на PG** (`jobs` + `FOR UPDATE SKIP LOCKED`), без BullMQ.
  `enqueue(..., { tx })` можливий лише в тій самій БД, що й дані. Захоплення — `locked_until` +
  `claim_token` (див. «Контракт черги»), **а не** Redis-lease планувальника.
- Двигун черги в `vendor/queue` працює над абстрактним `QueueStore`; PG-адаптер і `enqueue` з
  транзакцією — в `app/queue` (core boundary: `vendor/` не імпортує `database/`, бо той тягне
  `app/`).
- На чергу переводяться **8** викликів `emailService.send`, а не 3; лист OAuth — задача модуля
  `oauth`, а не базова.
- Курсорних списків **6**, не 4. Спільні лише масив `items` і `nextCursor`; розширення (`total`,
  `unreadCount`, `current`) лишаються. Конвенцію `sort=&filter[...]` прибрано зі scope.
- «Хук демо-даних у сіді» не робимо окремо: механізм уже є (`scripts/seed/module-seed.ts`).
- OpenAPI — опційна, лише після появи конкретного споживача; Scalar/Swagger UI не додаємо.

## Стан на 2026-12-12 (`dev` @ `a7a7e7d5`)

- **Видача токенів.** `app/shared/auth/one-time-token.ts` → `issueTokenLocked()` сам відкриває
  `withTransaction` (`database/transaction.ts`): lock рядка користувача → `check` → анулювання
  попередніх токенів → вставка. Сирий токен повертається **після коміту**, лист шле виклик; рядок,
  повернений `repository.create(...)`, не зберігається. `withTransaction` комітить **будь-яке**
  повернене значення, зокрема `Result.err`, і відкочує лише на throw; поряд є
  `withTransactionResult` (`app/shared/db/transaction-result.ts`), що відкочує й на `Result.err`.
  Викликають `issueTokenLocked()`: `password-reset-service` (1), `email-verification-service` (2),
  `oauth-service` (1).
- **Репозиторій токенів** (`app/shared/auth/token-repository.ts`): `create`, `findByTokenHash`,
  `invalidatePendingByUserId`, `markUsed`, `burn`; `findById` немає. Час — `statementTime` =
  `(clock_timestamp() AT TIME ZONE 'UTC')`: колонки — `timestamp` без поясу з UTC, `now()`
  фіксується на початку транзакції.
- **Пошта.** `app/shared/notifications/email-service.ts`: збій транспорту кидає (ADR 0004);
  `mailConfig.enabled = false` (dev/тести) → `send` повертає помилку конфігурації.
    - Публічний `forgotPassword` відповідає загальним успіхом, а лист запускає
      `void sendPasswordResetEmailInBackground(...)` (`password-reset-service.ts:154`): збій SMTP не
      дає 500, але лист губиться при рестарті, і рестарт одразу після відповіді може обірвати
      транзакцію видачі до коміту.
    - Верифікація пошти: `void` у `email-verification-service.ts:420` (повторна відправка),
      `auth-service.ts:249` (після реєстрації), `auth-service.ts:1042` (після входу без
      підтвердження); `sendLinkVerificationEmail` (з `auth-service`, `oauth-service`) — синхронний,
      збій SMTP визначає HTTP-відповідь. Повторна відправка обмежена лише
      `throttlePolicies.resendVerificationUser` (`resendAvailableAt` є лише в SMS-челенджах).
    - Лист підтвердження зв'язку OAuth (`oauth-service.ts`, ~920–950) рендериться з `provider`,
      `providerName`, `addresseeName`; `oauth` — опційний модуль (`modules/oauth`), базовий код його
      не імпортує (`layering.spec.ts`, межа модулів).
    - Фонові повідомлення без токенів (`.catch` + лог, вимкнена пошта не ламає дію):
      `password-reset-notice-service`, `mfa-notice-service`, `shared/auth/sign-in-method-notice`,
      `shared/auth/new-sign-in-notice`.
- **Core boundary.** `database/db.ts` → `relations.ts` → `schema.ts` → `app/shared/domain/*`; так
  само `database/transaction.ts` і `database/db-clock.ts`. `layering.spec.ts` (`coreToAppPaths`)
  ловить транзитивні шляхи `vendor/ → database/ → app/`, `VENDOR_TO_APP_BASELINE = []`; жоден
  prod-файл `vendor/` не імпортує `database/`.
- **Планувальник.** `vendor/scheduler` (`createScheduler`, `withJobLease` на Redis-lease
  `sched:lease:<name>`), задачі — `app/scheduler/jobs/index.ts` + `jobs.ts` фіч. Зупинка
  (`src/index.ts`, `stopHandler`): `scheduler.stop()` → `stopServer()` → drain WS → `pool.end()`;
  `stopServer()` (`vendor/start/server.ts`) лише закриває сокет прослуховування і WS, активних
  HTTP-обробників не чекає. Невдала перевірка схеми відповіді (`checkHandlerResponse`) дає 500.
- **Курсорні списки:**

    | Список                    | Де                                                                                        | Курсор                                                                                                                                                               | Відповідь зараз                                                                                                 |
    | ------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
    | Аудит                     | `features/admin/audit-events-query-service.ts`                                            | `occurred_at` текстом PostgreSQL (мкс) + `id`; `limit` немає (`AUDIT_EVENTS_PAGE_SIZE = 50`), `'+': 'reject'`; SQL `(occurred_at, id) < ($1::timestamp, $2::bigint)` | `items`, `nextCursor`                                                                                           |
    | Користувачі (адмін)       | `features/admin/admin-user-service.ts`                                                    | `id`                                                                                                                                                                 | `total`, `hasMore`, `nextCursor`                                                                                |
    | Історія онлайну           | `features/admin/admin-online-history-service.ts`                                          | `id`                                                                                                                                                                 | `total`, `limit`, `hasMore`, `nextCursor`                                                                       |
    | Сповіщення                | `features/notifications/notification-repository.ts`                                       | `before` (id); власні `NOTIFICATIONS_PAGE_DEFAULT/MAX`, `'+': 'reject'`                                                                                              | `items`, `unreadCount`, `next`                                                                                  |
    | Сесії                     | `features/account/session-list-service.ts`, `vendor/utils/session/session-page-cursor.ts` | позиція в Redis-індексі; `limit` немає, `SESSION_PAGE_SIZE = 50`; поганий курсор → `badRequest('Invalid cursor')`                                                    | `current` (лише 1-ша сторінка), `others`, `nextCursor`; сторінка може бути короткою чи порожньою **з** курсором |
    | Чат підтримки (`support`) | `features/support/support-service.ts`                                                     | `before` (id); власні `SUPPORT_HISTORY_*_PAGE_SIZE`                                                                                                                  | `status: 'ok'`, `data` (oldest-first), `hasMore`                                                                |

- **Offset:** `PaginationFields` (`page`, `limit`) — `usage` (модуль `ai`), KB (модуль `support`).
- **Фронтенд-споживачі списків:** `useActiveSessions`, `useAuditLogQuery`, `stores/notifications.ts`,
  `stores/support.ts`, `useSupportChat`, `utils/api.ts`, `AdminUsersView`, `AdminHistoryOnlineView`,
  `AdminAuditLogView`, `ActiveSessions.vue`, `DashboardSecurityCard.vue` — і їхні тести.
- **PG-тести:** 79 файлів, **одна тимчасова БД на запуск** (`test-support/pg-global-setup.ts`);
  Vitest перевикористовує worker для кількох файлів поспіль. `insert(users)` — 66 разів у 57 файлах.
  Паролі — scrypt через `metautil` (`hashPassword`, `app/features/auth/dummy-password-hash.ts`).
  `users.phone` — `varchar(20)`, E.164; CHECK `users_staff_role_verified_email` (роль staff лише з
  підтвердженою поштою).
- **Помилки.** `shared/src/errors` — `ErrorCode` (14), `csrf-reasons`, `session-reasons`; `AppErrorCode`
  (`app/shared/errors/errors.ts`) не містить `validation_failed` — його віддає лише валідатор
  маршруту. У бекенді ~71 різний літерал `reason:`; внутрішні сигнали, що стають `Result.ok`:
  `NO_EMAIL` (`password-reset-service.ts`), `ALREADY_VERIFIED` (`email-verification-service.ts`).
  Фактичні виходи помилок:
    - HTTP: `route.responseCheck` перевіряє лише payload контролера; `sendErrorResponse`
      (`vendor/start/server.ts:380`) — кинуті помилки; **middleware** (`csrf_guard`,
      `permission_guard`, `session_web`, `auth_guard`) пишуть `responseData.status` + `payload` без
      винятку — такий запит обходить і `responseCheck`, і `sendErrorResponse` та йде прямо в
      `sendResponse` (`server.ts:327`); так само маршрути без `ResponseSchema`.
    - WS: бізнес-помилки в `data` через `responseCheck`; транспортні — `createWsErrorEnvelope`
      (`vendor/utils/network/ws-error-envelope.ts`); **WS-middleware** (`ws_can:*`,
      `app/http/ws-permission-guard.ts`) пише `responseData.data = mapWsControllerError(...)` без
      `next()` — `ws-api-dispatcher.ts` повертає його, оминаючи `responseCheck` і конверт.
- **Шифрування.** `app/shared/auth/mfa/secret-box.ts`: `createSecretBox(keys)` — AES-256-GCM
  (`iv | tag | ciphertext`), `keyId`, `associatedData` (AAD), ротація списком ключів; тип ключа —
  `MfaEncryptionKey` з `#config/mfa.js`. Використовують `mfa-secret-box.ts`, `totp-service.ts`.
- **Серіалізатор маршрутів:** `vendor/routing/serialize-routes.ts` віддає схеми й метадані; одна
  об'єднана схема виходу без HTTP-статусів, `:param` не розбирається.

## feat-445. Фабрики тестових даних

Залежності: —. Поведінка застосунку не змінюється. Перед стартом — інвентар тестових даних.

- [ ] Інвентар: для кожного `insert(<table>)` у `*.pg.test.ts` — підготовка даних, перевірка самої
      вставки/схеми чи навмисне порушення обмеження (unique, FK, check, тригер). Сутності з ≥ 3
      ручними вставками отримують фабрику.
- [ ] `test-support/factories/`: `createFactories(import.meta.url)` повертає фабрики, прив'язані до
      файлу: `makeUser(db, overrides?)`, `makeAdmin`, `makeSession`, далі — за інвентарем. Повертаються
      branded id (`test-support/ids.ts`); `db` — з'єднання або транзакція.
- [ ] **Унікальність у спільній БД:** ключ файлу — хеш `import.meta.url` (не `VITEST_POOL_ID`: один
      worker проганяє кілька файлів поспіль), лічильник — `Map<fileKey, number>`. Email —
      `u-<file-hash>-<n>@test.local` (повний хеш, 12 hex). Значення детерміновані, без
      `Math.random`/часу.
- [ ] **Телефон за замовчуванням не ставиться** (`phone = null`); `makeUser({ withPhone: true })` дає
      E.164 у межах `varchar(20)`: `+1555<4 цифри префікса файлу><3 цифри номера>`. Простір префіксів
      скінченний, тому spec у `test-support/` перебирає всі наявні `*.pg.test.ts`, обчислює префікси і
      падає на колізії (виправлення — сіль у `createFactories(import.meta.url, { salt })`).
- [ ] `makeAdmin` за замовчуванням ставить `email` і `emailVerifiedAt` (CHECK
      `users_staff_role_verified_email`).
- [ ] **Пароль:** один заздалегідь обчислений хеш `metautil.hashPassword` (scrypt, ті самі параметри,
      що й у застосунку — `validatePassword` читає їх із хеша); `makeUser({ password })` хешує лише
      явно заданий. Spec: вхід з паролем за замовчуванням проходить через справжній
      `validatePassword`.
- [ ] `overrides` типізовані від `typeof users.$inferInsert`.
- [ ] Переведено тести, де вставка — підготовка даних.
- [ ] Перевірка унікальності — **в межах одного запуску**: два PG-файли
      (`factories-a.pg.test.ts`, `factories-b.pg.test.ts`) викликають ту саму фабрику (з телефоном і
      без) з початковим лічильником і вставляють у спільну БД без конфлікту unique; spec колізій
      префіксів покриває решту пар файлів. Два окремі запуски `make test-pg`
      нічого не доводять (кожен створює власну БД); режиму повторного використання БД не вводимо.
- [ ] Охорона: spec у `test-support/` (як `no-postgres-in-unit-tests.ts`) — `insert(users)` у
      `*.pg.test.ts` лише з явного списку винятків з причиною на кожен рядок: тести схеми, тести
      вставки, **сценарії з навмисним порушенням обмежень БД**. Список тільки зменшується.
- [ ] `vendor/utils/errors/scrub-error.pg.test.ts` (навмисне порушення unique) лишається в списку
      винятків і **не** переводиться на фабрики: `test-support/factories` тягне `database/schema.ts` →
      `app/shared/domain/*`, а спеки `vendor/` не мають залежати від `app/`.
- [ ] Документація: розділ «Фабрики» в `documentation/backend/testing.md` і `en/`; генератор
      `gen:resource` і skill `backend-feature` використовують фабрики в згенерованому PG-тесті.

**Приймання:** `make check`; `make test-pg` — усі наявні тести проходять (виконані/пропущені до і
після, нові тести фабрик — окремим рядком; час до/після — у доказі); пара `factories-a`/`factories-b`
зелена в одному запуску; spec колізій префіксів зелений.

## feat-446. Каталог кодів помилок (`reason`)

Залежності: —. Готує пагінацію (`invalid_cursor`), `useApiForm` і `i18n:check` з Ф6.

- [ ] **Спершу внутрішні сигнали:** `NO_EMAIL` (`password-reset-service.ts`) і `ALREADY_VERIFIED`
      (`email-verification-service.ts`) → окремі варіанти результату (`{ kind: 'no_email' }`,
      `{ kind: 'already_verified' }`), а не `badRequest(..., reason)`; так само — інші внутрішні
      `reason` з інвентаря. Лише після цього типізуються хелпери.
- [ ] Інвентар `reason`: на дріт (HTTP/WS-помилки) чи діагностика в логах. Діагностичні `reason` у
      логах лишаються вільним текстом і не входять у каталог.
- [ ] `shared/src/errors/reasons.ts`: `ErrorReason` як `as const`, згрупований за доменом; `csrf-` і
      `session-reasons` входять у нього; `invalid_cursor` — одразу. Без ArkType (фронтенд імпортує
      `errors`).
- [ ] Хелпери помилок (`badRequest`, `forbidden`, `conflict`, …) приймають `ErrorReason`.
- [ ] **Порядок перевірок:** `CanonicalErrorResponseSchema` **не** обмежує `reason` каталогом (лишається
      `string`): інакше `responseCheck` у строгому режимі перетворив би невідомий код контролера на
      500 (`checkHandlerResponse`) ще до транспорту, а той самий код від middleware — ні. Під час
      компіляції `reason` обмежує тип хелперів; у рантаймі — лише перевірка на виходах нижче.
- [ ] **Перевірка на фактичних виходах транспорту** — одна функція `guardErrorReason(payload)` у
      `vendor/` (вона вже імпортує `shared/errors`, core boundary не порушується), викликана в
      кожній точці, через яку помилка залишає сервер:
    - HTTP `sendResponse` — коли payload є об'єктом зі `status: 'error'` (покриває middleware і
      маршрути без `ResponseSchema`);
    - HTTP `sendErrorResponse` — кинуті помилки;
    - WS `createWsErrorEnvelope` — транспортні помилки;
    - WS `ws-api-dispatcher.ts` — `responseData.data` на **кожному** поверненні диспетчера
      (основне, ранній `return` на rate-limit та інші), а не лише на останньому; покриває `ws_can:*`
      та інші WS-middleware.

    **Єдиний результат** для контролера й middleware, HTTP і WS: статус і `code` зберігаються,
    невідомий `reason` прибирається з відповіді, один лог `error` з маршрутом і кодом.

    **Режими:** `normal` (рантайм: прибрати + лог) і `strict` (кинути). `test-support` вмикає
    `strict` для всього набору, щоб невідомий код у будь-якому тесті валив його; тести штатної
    поведінки явно перемикаються на `normal` (`withErrorReasonMode('normal', ...)`).

- [ ] Тести межі: `reason`, переданий змінною чи зібраний рядком поза каталогом, ловиться в кожній із
      чотирьох точок; окремо — **помилка HTTP-middleware** (`csrf_guard`, `permission_guard`) і
      **помилка WS-middleware** (`ws_can:*`) з невідомим `reason`. Перевіряються реальні HTTP- і
      WS-відповіді: контролер і middleware з тим самим невідомим кодом дають однаковий результат
      (той самий статус і `code`, без `reason`, один лог), жодного 500. Ці транспортні тести
      працюють у режимі `normal`.
- [ ] Окремий тест режиму `strict`: невідомий `reason` на виході → виняток із назвою маршруту й коду.
- [ ] Фронтенд: мапа `reason` → ключ i18n (`errors.reason.<code>`) у `uk`, `en`, `pl`; spec — кожен
      `ErrorReason` має переклад у кожній локалі. **Невідомий код** (новіший бекенд) → загальний текст
      за `ErrorCode`, без падіння; spec на це.
- [ ] Документація: сторінка про помилки й відповіді в `documentation/backend/` (обидві локалі) —
      таблиця кодів перевіряється тестом проти каталогу.

**Приймання:** `make check`; тести чотирьох виходів і обох middleware-сценаріїв; вручну — помилка входу й CSRF показують перекладений
текст у двох локалях.

## feat-447. Спільна курсорна пагінація

Залежності: feat-446 (`invalid_cursor` у каталозі); зручніше після feat-445. Змінює формат на дроті
шести списків; фронтенд адаптується в тому самому PR (без `usePagedList` — це Ф6).

### Контракт пагінації

- **Запит:** фабрика `cursorPageQueryFields({ defaultLimit, maxLimit })` → `'cursor?'` + `limit`;
  `before` (сповіщення, чат) → `cursor`. Сповіщення й чат передають свої наявні константи
  default/max, сповіщення зберігають `'+': 'reject'`. **Аудит отримує `limit`** (зараз фіксований
  `AUDIT_EVENTS_PAGE_SIZE = 50`; default 50) і зберігає `'+': 'reject'`. **Сесії `limit` не приймають**: сторінку
  обмежують `SESSION_PAGE_SIZE` і ліміт сканування Redis-індексу — задокументований виняток.
- **Курсор у query-схемі** — лише `1 <= string <= 512`, **без регулярного виразу**: ні алфавіту
  base64url, ні формату `v1.` в ArkType. Інакше сміття на кшталт `?cursor=!!!` чи старий курсор
  відсікалися б як `validation_failed` без `reason`. Алфавіт, префікс версії й вміст перевіряє лише
  `decodeCursor`.
- **Відповідь:** спільне ядро `{ items: T[]; nextCursor: Cursor | null }` + розширення списку:
    - адмінські користувачі й історія онлайну — `total`; `hasMore` і `limit` (історія онлайну)
      **прибираються**: «є ще» = `nextCursor !== null`;
    - сповіщення — `unreadCount`; `next` → `nextCursor`;
    - сесії — `current` (лише без курсора) + `items` (було `others`); `current` ніколи не входить у
      `items`;
    - чат `support` — `status: 'ok'` → `'success'`, `data` → `items`, `hasMore` → `nextCursor`;
      `items` лишаються oldest-first (порядок показу), курсор — найстаріше повідомлення сторінки.
      Зміна `status` — **лише** в `getChatHistory`; `deleteChatHistory`, WS-контролер `support` і
      KB-контролери лишаються на `status: 'ok'` (у `stores/support.ts` — коментар біля перевірки).
- **Семантика `nextCursor`:** `null` — список вичерпано. Не-`null` — питати далі, **навіть якщо
  сторінка коротша за `limit` чи порожня** (сесії: індекс може містити прострочені записи). Клієнт
  зупиняється лише на `null`.
- **Курсор:** непрозорий base64url `v1.<payload>`; payload — ключ списку текстом без втрати точності.
- **Невалідний чи старий курсор** (без префікса, чужа версія, сміття) → `decodeCursor` дає `null` →
  **400 `bad_request` з `reason: invalid_cursor`** (як зараз у сесіях, але з кодом). Фронтенд на цей
  `reason` скидає список на першу сторінку.
- **Реліз і відкриті вкладки.** Перехідного періоду сумісності немає (шаблон без продакшну, сумісність
  назад не потрібна). Стара вкладка після релізу: `before` у сповіщеннях і чаті — **однаково 400
  `validation_failed`** (обидві query-схеми з `'+': 'reject'`; чат зараз мовчки ігнорував би
  невідомий ключ і віддав першу сторінку знову); відсутній `hasMore` стара SPA читає як «більше
  немає». Оновлення вкладки підтягує нову SPA. Це записано в описі PR і на сторінці пагінації
  (`::: warning` для застосунків, що вже мають користувачів: там потрібен перехідний період або
  примусове оновлення SPA).

### Реалізація

- [ ] `shared`: `cursorPageQueryFields(...)`, `CursorQuerySchema` (`1..512`), `CursorPage<T>`,
      фабрика схеми `cursorPageSchema(item, extra?)` (ArkType лише в `responses/`);
      `PaginationFields` → `OffsetPageFields` з коментарем, коли що обирати.
- [ ] `vendor/utils/db/keyset.ts` — **лише чисті функції без імпорту `database/`** (core boundary):
      `encodeCursor(version, parts)` / `decodeCursor(text, version, parse)` → `null` на будь-яке
      відхилення; `takePage(rows, limit, keyOf)` (рядки в порядку ключа, читає `limit + 1`).
      Побудова SQL `(a, b) < (x, y)` — хелпер `keysetAfter(columns, after)` в
      `app/shared/db/keyset-sql.ts` (один напрямок; змішані — поза scope).
- [ ] Аудит: той самий SQL-тип, що й колонка — `$1::timestamp` (не `timestamptz`), з тексту
      PostgreSQL з мікросекундами, без проходу через JS `Date`; змінюється лише кодування курсора.
      `AdminAuditEventsQuerySchema` отримує `limit` через `cursorPageQueryFields` і зберігає
      `'+': 'reject'`; `AUDIT_EVENTS_PAGE_SIZE` стає default.
- [ ] Чат `support`: `takePage` викликається на рядках у порядку `id DESC` **до** `reverse()`, тож
      курсор — найстаріше повідомлення сторінки, а не найновіше.
- [ ] Переведено аудит, користувачів, історію онлайну, сповіщення, чат `support` — на
      `keysetAfter` + `takePage`; сесії лишаються на Redis-індексі, але кодують курсор через
      `encodeCursor` і віддають контракт вище.
- [ ] Контракти й схеми відповідей шести маршрутів; фронтенд-споживачі (див. «Стан», з
      `stores/support.ts` і `useSupportChat`) — заміна полів і обробка `invalid_cursor`.
- [ ] Генератор `gen:resource` і skill `backend-feature`: список ресурсу — курсорний.
- [ ] Документація: розділ «Пагінація» (контракт вище) у `documentation/backend/repositories.md` або
      окрема сторінка; сторінки змінених маршрутів (`audit-log.md`, `notifications.md`, `account.md`,
      сторінка `support`) — обидві локалі.

### Тести

- [ ] Specs `keyset.ts`: круговий обіг, підроблений/обрізаний курсор, курсор без версії й зі старою
      версією → `null`.
- [ ] PG-тест на кожен SQL-список: дві сторінки без пропусків і повторів за однакового першого ключа
      (вирішує `id`); розширення (`total`, `unreadCount`) присутні на кожній сторінці.
- [ ] **Аудит:** події, що відрізняються лише на 1 мкс (і однакові до мкс з різним `id`), на межі
      сторінки — жодна не губиться й не дублюється. Той самий прогін двічі: з `TimeZone = 'UTC'` і з
      поясом сесії, відмінним від UTC (`SET TIME ZONE 'Pacific/Chatham'`), — порядок і сторінки
      однакові.
- [ ] Чат `support`: друга сторінка продовжує від найстарішого повідомлення першої; порядок у
      `items` — oldest-first.
- [ ] Redis-тест сесій: порожня сторінка з не-`null` курсором → наступний запит продовжує; `current`
      лише на першій сторінці.
- [ ] HTTP-тест: старий формат курсора → 400 `bad_request` + `invalid_cursor` на кожному з шести
      маршрутів; курсор довший за 512 → `validation_failed`.
- [ ] HTTP-тест: **старий параметр** `?before=123` у чаті `support` і сповіщеннях → 400
      `validation_failed` в обох (окремий сценарій від старого значення в `?cursor=`).

**Приймання:** у бекенді немає власних `encode*Cursor`/`decode*Cursor` поза `keyset.ts`;
`make check`, `make test-pg`, `make test-redis` (з кількостями), `pnpm --filter frontend test:e2e`;
вручну — гортання аудиту, сповіщень, сесій, адмінських користувачів (лічильник `total` на місці) і
чату підтримки.

## feat-448. Черга задач на PG: двигун + ADR

Залежності: —. Поведінка застосунку не змінюється (жоден виклик ще не переведено). Черга — у базі,
не модуль: на неї спирається `auth`.

### Розкладка по шарах

- **`vendor/queue`** (нічого з `app/` і `database/`): `defineQueueJob`, інтерфейс `QueueStore`
  (`reap`, `claim`, `complete`, `retry`, `kill`, `extend`), шифрування payload через спільний
  `vendor/utils/crypto/secret-box.ts`, backoff,
  `createQueueWorker({ store, jobs, concurrency, pollMs })` + `runOnce()`. Двигун не знає SQL і
  годинника БД — як `initServer` отримує маршрути й middleware з `app/`.
- **`app/queue`**: `PgQueueStore` над таблицею `jobs`; `enqueue(job, payload, { tx?, runAt?, dedupeKey? })` з `DbExecutor`/транзакцією; реєстр `app/queue/jobs/index.ts` зі слотом
  `// @module-slot queue-jobs` (новий запис в `ASSEMBLY_POINTS` у `layering.spec.ts`); збірка
  worker'а.
- Час у SQL черги — годинник БД просто в запиті, без імпорту `db-clock.ts` у `vendor/`.
- **Secret box** переноситься з `app/shared/auth/mfa/secret-box.ts` у
  `vendor/utils/crypto/secret-box.ts` з загальним типом ключа `{ id: string; key: Buffer }` замість
  `MfaEncryptionKey`; MFA (`mfa-secret-box.ts`, `totp-service.ts`) і черга використовують одну
  реалізацію. Другої реалізації AES-256-GCM немає.

### Контракт черги

**Час.** Таблиця `jobs` іде за конвенцією проєкту: `timestamp` без поясу з UTC, у SQL —
`(clock_timestamp() AT TIME ZONE 'UTC')` (позначено нижче `<now>`), не `now()`, бо `now()`
фіксується на початку транзакції. Рішення й альтернатива (`timestamptz`) — в ADR.

**Крок 1 — reap** прострочених спроб (рядок `running` з `locked_until < <now>`, будь-якого `name`):

```sql
UPDATE jobs SET
    status         = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'pending' END,
    last_error     = 'abandoned',
    run_at         = CASE WHEN attempts >= max_attempts THEN run_at
                          ELSE <now> + make_interval(secs => $reap_delay_ms / 1000.0) END,
    finished_at    = CASE WHEN attempts >= max_attempts THEN <now> END,
    payload        = CASE WHEN attempts >= max_attempts AND sensitive THEN NULL ELSE payload END,
    payload_key_id = CASE WHEN attempts >= max_attempts AND sensitive THEN NULL
                          ELSE payload_key_id END,
    dedupe_key     = CASE WHEN attempts >= max_attempts THEN NULL ELSE dedupe_key END,
    claim_token    = NULL,
    locked_until   = NULL
WHERE id IN (
    SELECT id FROM jobs
    WHERE status = 'running' AND locked_until < <now>
    FOR UPDATE SKIP LOCKED
    LIMIT $n
)
```

Reap — один масовий UPDATE, тож затримка повернення в `pending` — проста фіксована
`$reap_delay_ms` (без jitter); backoff з jitter (інжектовані годинник і random) обчислюється в
`vendor/queue` лише для `retry()` однієї задачі, що передає готовий `run_at`. Рядок, що став `dead`,
зберігає `run_at`.

**Крок 2 — claim** лише готових `pending` зареєстрованих типів:

```sql
UPDATE jobs SET
    status       = 'running',
    claim_token  = gen_random_uuid(),
    attempts     = attempts + 1,
    locked_until = <now> + make_interval(secs => (timeout_ms + $margin_ms) / 1000.0)
WHERE id IN (
    SELECT id FROM jobs
    WHERE status = 'pending' AND run_at <= <now> AND name = ANY($registered_names)
    ORDER BY run_at
    FOR UPDATE SKIP LOCKED
    LIMIT $n
)
RETURNING *
```

- **Облік спроб.** `attempts` збільшується лише в claim, тож після claim `1 <= attempts <= max_attempts`: за `max_attempts = 1` виконується рівно одна спроба, за `3` — три. Спроба, що
  впала разом із worker'ом, врахована; reap повертає рядок у `pending` або, якщо спроб не лишилося,
  у `dead` (`abandoned`) без виклику обробника.
- **Таймаут на рядок.** `timeout_ms` — колонка, заповнена з `defineQueueJob` в `enqueue`; один batch
  може захопити задачі різних типів з різними таймаутами.
- **Невідомі типи** (rolling deploy, вимкнений модуль) не захоплюються; на старті worker логує
  кількість `pending` з незареєстрованим `name`.
- **Власник спроби.** Кожен перехід зі стану `running` (`done`, повтор → `pending`, `dead`,
  продовження `locked_until`) — `UPDATE … WHERE id = $id AND status = 'running' AND claim_token = $token`. 0 змінених рядків → спроба вже не належить worker'у: результат відкидається, один лог
  `warn` («late result»), побічних дій двигуна немає.
- **Таймаут обробника.** `AbortSignal` спрацьовує до `locked_until` (із запасом, як
  `JOB_FINALIZE_MARGIN_MS` у планувальнику); перевищення — помилка спроби.
- **Доставка «щонайменше один раз».** Старий обробник може виконати побічну дію після
  перехоплення, а збій між побічною дією і фіксацією `done` дає повтор. `claim_token` захищає лише
  **стан задачі**, а не зовнішні дії. Обробники або ідемпотентні, або документують можливий дубль.
- **Payload.** Валідується ArkType-схемою задачі в `enqueue` і перед `handle`. Задача з
  `sensitive: true` → payload шифрується спільним secret box з AAD = `job.name` (шифротекст не
  переноситься на задачу іншого типу). Представлення: `payload jsonb = {"v": 1, "ct": "<base64 iv|tag|ciphertext>"}`,
  id ключа — окрема колонка `payload_key_id` (видно, які рядки ще на старому ключі під час ротації).
  При `done` і `dead` у `sensitive`-задачі `payload` і `payload_key_id` → `null`; така задача в
  `dead` **не придатна до ручного повтору**.
- **`dedupe_key`.** Область унікальності — тип задачі: частковий унікальний індекс
  `(name, dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('pending', 'running')`, тож різні
  типи не перетинаються без префіксів. Ключ, похідний від персональних даних (адреса), — HMAC-SHA-256
  з **окремим стабільним ключем `QUEUE_DEDUPE_KEY`**, а не голий хеш і не `QUEUE_PAYLOAD_KEYS`:
  ротація ключа шифрування не змінює HMAC, тож задача, поставлена до ротації, і далі відсікає
  дубль. `QUEUE_DEDUPE_KEY` міняється лише за порожніх `pending`/`running` (записано в ADR і на
  сторінці черги). При переході в `done` і `dead`
  `dedupe_key` → `NULL` **для всіх задач** (індекс однаково покриває лише `pending`/`running`), тож
  після завершення ключ не зіставляється з `users.email`.
- **`enqueue`.** `INSERT … ON CONFLICT (name, dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('pending', 'running') DO NOTHING RETURNING id`
  → `{ enqueued: true, id }` або `{ enqueued: false }`; колізія не кидає й не повертає `Result.err`,
  тож дубль не відкочує `withTransactionResult` виклику.
- **Транзакційне завершення.** Обробник, чий результат — зміни в БД (видача токена, постановка
  дочірньої задачі), завершує задачу **в тій самій транзакції**: `ctx.completeIn(tx)` виконує
  `UPDATE jobs SET status = 'done', … WHERE id = $id AND status = 'running' AND claim_token = $token`
  через `QueueStore` (тип виконавця — параметр `QueueStore<TExecutor>`, `vendor/` не знає Drizzle).
  0 рядків → `Result.err('claim_lost')` → транзакція обробника відкочується повністю, двигун не
  робить свого `done`. Після коміту задача вже `done`: падіння worker'а після коміту не дає
  повтору, а втрачена спроба не комітить побічних змін у БД.
- **`QUEUE_ENABLED`** керує лише запуском worker'а в цьому процесі; `enqueue()` пише в `jobs` завжди
  (готовність до окремого worker-процесу). Дефолт у `.env.example` і dev — `true`, інакше листи
  мовчки лишаються в `jobs`; при `false` старт логує, що worker вимкнено.
- **Класифікація збою обробника.** Throw → повторювана помилка (backoff, потім `dead`). Обробник може
  явно повернути `{ outcome: 'fail', retry: false, code }` → одразу `dead`. Обидва шляхи пишуть код у
  `last_error`.
- **`last_error` і логи.** Для звичайних задач — повідомлення через `scrub-error`. Для
  `sensitive`-задач — **лише код із закритого переліку** (`transport_error`, `mail_not_configured`,
  `invalid_message`, `timeout`, `abandoned`, `handler_error`) і id задачі, без тексту винятку:
  `scrub-error` зберігає повідомлення звичайних винятків, а помилка SMTP може повторювати адресу чи
  вміст.

### Реалізація

- [ ] ADR `docs/adr/00NN-job-queue-on-postgres.md`: PG проти Redis/BullMQ; розкладка
      `vendor`/`app`; reap + claim, `claim_token`, облік спроб; час у `timestamp` UTC; «щонайменше
      один раз» і дублі зовнішніх дій; шифрування `sensitive`-payload і ротація ключа; worker у
      процесі сервера (окремий процес — потім).
- [ ] Міграція `jobs`: `id`, `name`, `payload jsonb` (nullable; для `sensitive` — `{ v, ct }`),
      `sensitive bool`, `payload_key_id text` (nullable),
      `status` (`pending` | `running` | `done` | `dead`), `claim_token uuid`, `attempts`,
      `max_attempts`, `timeout_ms integer NOT NULL`, `run_at`, `locked_until`, `last_error` (для
      звичайних задач — через `scrub-error`, для `sensitive` — лише код із переліку), `dedupe_key`
      (nullable, HMAC для персональних даних), `created_at`, `finished_at`.
- [ ] Індекси — часткові: `(run_at) WHERE status = 'pending'`, `(locked_until) WHERE status = 'running'`, `(finished_at) WHERE status IN ('done', 'dead')` (retention); унікальний
      `(name, dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('pending', 'running')`.
- [ ] Перенесення secret box у `vendor/utils/crypto/` (окремий коміт, MFA-тести зелені до змін черги).
- [ ] `vendor/queue`: двигун за «Розкладкою»; backoff з jitter лише для `retry()` (годинник і random
      інжектуються);
      graceful shutdown — перестає брати нові, чекає поточні до межі, незавершені повертає reap.
- [ ] `app/queue`: `PgQueueStore`, `enqueue`, реєстр зі слотом; унікальність імен перевіряє
      `createQueueWorker`.
- [ ] **Очікування активних HTTP-запитів.** `stopServer()` зараз лише закриває сокет прослуховування
      і WS, не чекаючи обробників. У `vendor/start/server.ts` — лічильник запитів у роботі та
      `drainHttp(timeoutMs)`: після закриття сокета чекає, доки активні обробники завершаться,
      обмежено в часі (`SHUTDOWN_HTTP_DRAIN_MS`); незавершені на межі — один лог `warn` з кількістю.
- [ ] **Keep-alive.** `us_listen_socket_close` не закриває вже відкриті HTTP/1.1 keep-alive
      з'єднання, і вони приймають нові запити. Тому `stopServer()` ставить у `server.ts` прапорець
      `stopping = true`: новий запит на такому з'єднанні одразу отримує 503 із закриттям з'єднання,
      а запити, що добігають під час `drainHttp`, теж закривають з'єднання після відповіді. Закриття —
      через наявний `closeConnection: true` → `res.end(body, true)` (`vendor/start/server.ts`): uWS
      сам додає `Connection: close` і закриває сокет після відправки. `res.close()` після `res.end()`
      не викликається — об'єкт `res` уже недійсний.
- [ ] Порядок зупинки в `src/index.ts`: `stopServer(type)` → `drainHttp(...)` (запити, що вже
      виконуються, встигають зробити `enqueue` і відповісти) → `queueWorker.stop()` (активні задачі
      фіксують `done`/`pending`) → `pool.end()`. Старт — з урахуванням остаточного збою старту
      (feat-444). `drainHttp` викликається з `stopGracefully`, **не** з `stopHandler`.
- [ ] **Неперехоплений виняток** (`handleUncaughtException`): стан процесу вже може бути
      пошкоджений, тож без `drainHttp` і без очікування `SHUTDOWN_HTTP_DRAIN_MS`; worker зупиняється з
      перериванням активних задач (їх поверне reap), процес виходить з кодом 1.
- [ ] Scheduler-задача `queue-jobs-retention`: видаляє `done` старші N днів, `dead` — старші M.
- [ ] CLI `pnpm queue:retry <id>`: `dead` → `pending` лише для задач без `sensitive`; для
      `sensitive` — відмова «payload очищено, повторіть дію, що створила задачу».
- [ ] Env: `QUEUE_ENABLED`, `QUEUE_CONCURRENCY`, `QUEUE_POLL_MS`, `QUEUE_PAYLOAD_KEYS` — один список
      у форматі `MFA_ENCRYPTION_KEYS` (`k2:<base64>,k1:<base64>`: перший шифрує, усі розшифровують,
      той самий парсер; одна конвенція ротації на весь бекенд), `QUEUE_DEDUPE_KEY` (стабільний, без
      ротації), строки retention — `.env.example`
      (плейсхолдери), `documentation/backend/configuration.md`.
- [ ] `validateRuntimeConfig()`: `QUEUE_PAYLOAD_KEYS` (хоч один ключ) і `QUEUE_DEDUPE_KEY` обов'язкові, якщо
      зареєстровано хоч одну `sensitive`-задачу чи задачу з HMAC-ключем дедуплікації **незалежно від
      `QUEUE_ENABLED`** (API-процес без worker'а все одно шифрує payload і рахує HMAC), і завжди в
      production; формат і довжина ключів.
- [ ] **Підготовка ключів** (там само, де `MFA_ENCRYPTION_KEYS`): команда
      `pnpm --filter backend queue:keys` (як `mfa:keys`); `scripts/env-init.mjs` генерує обидва ключі
      для локального `.env` (`make setup`); `scripts/new-project.mjs` — для нового проєкту (і в
      підсумковому повідомленні); `scripts/prod-smoke.sh` — випадкові ключі для прогону;
      `docker-compose-prod.yml` — `${QUEUE_PAYLOAD_KEYS:?…}` і `${QUEUE_DEDUPE_KEY:?…}` з підказкою
      команди; `scripts/prod-local.sh` / `live-e2e.mjs` — якщо вони збирають власне оточення.
      Тести скриптів (`env-init.test.mjs`, `new-project.test.mjs`, `verify-compose-prod.test.mjs`)
      оновлено.

### Тести

- [ ] Specs: backoff, реєстр (унікальні імена), валідація payload, шифрування й розшифрування,
      ротація (старий ключ розшифровує, новий шифрує), `validateRuntimeConfig`.
- [ ] Layering: `vendor/queue` не імпортує `database/` і `app/` (наявний `coreToAppPaths` +
      `VENDOR_TO_APP_BASELINE = []`).
- [ ] PG: rollback `tx` не лишає задачі; два worker'и паралельно не беруть один рядок
      (`race-barrier.ts`); `dedupe_key` відсікає дубль; задача незареєстрованого типу не
      захоплюється.
- [ ] **PG, ключовий:** A захоплює → `locked_until` минає → reap → B захоплює (новий `claim_token`) →
      пізні `done`, повтор і `dead` від A змінюють 0 рядків; стан і `attempts` — як їх лишив B.
- [ ] PG, облік спроб: `max_attempts = 1` → рівно один виклик обробника; `max_attempts = 3` і три
      збої → три виклики, потім `dead`; worker падає на останній спробі → reap ставить `dead`
      (`abandoned`) без виклику обробника, `attempts` не перевищує `max_attempts`.
- [ ] PG: задачі з різними `timeout_ms` в одному batch отримують різні `locked_until`.
- [ ] PG: `sensitive`-payload у таблиці — `{ v, ct }` з `payload_key_id`; шифротекст, підставлений
      у задачу іншого `name`, не розшифровується (AAD); після `done`/`dead` — `payload` і
      `payload_key_id` `null`.
- [ ] PG: reap — рядок, що став `dead`, має `locked_until = NULL`, незмінний `run_at`; повернений у
      `pending` — `run_at = <now> + reap_delay`.
- [ ] PG: `enqueue` з наявним `dedupe_key` у транзакції виклику → `{ enqueued: false }`, транзакція
      комітиться, решта її змін на місці.
- [ ] `QUEUE_ENABLED=false`: `enqueue` пише рядок, worker не стартує; без `QUEUE_PAYLOAD_KEYS` за
      наявної `sensitive`-задачі старт відмовляє (spec `validateRuntimeConfig`).
- [ ] PG, **ротація:** задача з HMAC-ключем поставлена з `QUEUE_PAYLOAD_KEYS=k1:…` → ротація на
      `k2:…,k1:…` → та сама адреса → `{ enqueued: false }`; стара задача (ключ `k1`) розшифровується
      й обробляється, нова шифрується `k2`.
- [ ] PG, **транзакційне завершення:** обробник з `completeIn(tx)` — (а) падіння worker'а одразу після
      коміту → задача `done`, повторного виклику немає; (б) `claim_token` змінено до коміту (спробу
      перехоплено) → `claim_lost`, усі зміни обробника відкочено.
- [ ] PG: однаковий `dedupe_key` у задач різних `name` — обидві поставлені; після `done`/`dead`
      `dedupe_key = NULL`, і той самий ключ можна поставити знову.
- [ ] Транспорт: після `stopServer()` новий запит на наявному keep-alive з'єднанні → 503 і закрите
      з'єднання; запит, що добігав під час `drainHttp`, отримує відповідь і закрите з'єднання.
- [ ] Неперехоплений виняток: зупинка не чекає `SHUTDOWN_HTTP_DRAIN_MS`.
- [ ] **Транспортний тест shutdown:** запит тримається бар'єром (`race-barrier.ts`) перед `enqueue`
      → надходить сигнал зупинки (`stopGracefully`) → бар'єр відпускається → запит отримує відповідь,
      задача закомічена, пул закривається після цього. Другий випадок: запит довший за
      `SHUTDOWN_HTTP_DRAIN_MS` → лог `warn`, зупинка не зависає.
- [ ] Активна задача worker'а фіксує стан до `pool.end()`.

**Документація й skill:** сторінка `documentation/backend/queue.md` + `en/` (frontmatter `sidebar`,
запис у `TWINS`) з контрактом вище, розділ таблиці в `database.md`, посилання з `scheduler.md`
(«черга чи розклад»); skill `.claude/skills/background-job/SKILL.md`; `GLOSSARY.md` — «задача черги»
проти «задачі планувальника».

**Приймання:** `make check`; `make test-pg` і `make test-redis` з кількостями;
`pnpm docs:build && pnpm docs:verify`; `make prod-smoke` зелений з новими обов'язковими ключами;
`make setup` на чистій копії створює `.env` з обома ключами, і `make dev` стартує; вручну —
тестова задача, що падає двічі, проходить з третьої спроби (видно в таблиці `jobs`).

## feat-449. Листи через чергу

Залежності: feat-448.

### Видача токена й постановка в одній транзакції

- [ ] `issueTokenLocked()` переходить з `withTransaction` на `withTransactionResult`: відкат **і на
      `Result.err`, і на throw**.
- [ ] Рядок із `repository.create(...)` зберігається; `afterIssue?: (tx, { token, rawToken, user }) => Promise<AppResult<void>>` виконується в тій самій транзакції після вставки. Постановка листа
      — там. Будь-який збій (`Result.err` або throw з `afterIssue`, `enqueue`, `check`, вставки)
      відкочує все: попередній токен чинний, нового токена й задачі немає.
- [ ] `ITokenRepository.isPendingById(id, executor?)`: `used_at IS NULL AND expires_at > (clock_timestamp() AT TIME ZONE 'UTC')` (через наявний `statementTime`).

### Задачі

- [ ] Хелпер `defineTokenLinkEmailJob({ name, repository, render })` в `app/shared/notifications/`:
      `sensitive: true`; payload — `tokenId`, сирий токен (зашифровано), адресат, дані для рендера.
      Обробник: `isPendingById(tokenId)` → якщо ні, `done` з `outcome: 'skipped_stale'` без листа;
      інакше рендер і `emailService.send`.
- [ ] **Обробка результату `emailService.send()`:** throw (збій транспорту) → повтор; `Result.err`
      конфігурації (пошта не налаштована чи вимкнена) → `dead` з `mail_not_configured`; `Result.err`
      валідації листа (порожня тема, немає адресата) → `dead` з `invalid_message`. Повтор
      неповторюваних помилок лише спалював би спроби.
- [ ] Базові задачі в `app/queue/jobs/index.ts`: `auth.password-reset-request` (див. нижче),
      `email.password-reset`, `email.verify-registration` (реєстрація, повторна відправка, вхід без
      підтвердження), `email.verify-link`.
- [ ] Задача модуля: `oauth.verify-link` в `app/modules/oauth/queue-jobs.ts` (дані рендера —
      `provider`, `providerName`, `addresseeName`), підключена через слот `queue-jobs`; слот —
      у `modules/oauth/module.json`. Базовий код не імпортує `oauth` (межа модулів), профіль `base`
      без `oauth` збирається.
- [ ] `email.notice` (не `sensitive`) для чотирьох повідомлень без токенів; `dedupe_key` там, де
      повідомлення може задвоїтися.
- [ ] Логи й `last_error` не містять payload і посилань.

### Постановка в запиті

- [ ] App-хелпер постановки листа перевіряє `emailService.isConfigured()` **до** `issueTokenLocked`
      (не блокувати рядок користувача даремно); перевірка не в `vendor/queue`. Неналаштована пошта
      для листів із токенами — та сама відповідь, що й зараз: **публічний `forgotPassword` і далі
      повертає `GENERIC_RESET_MESSAGE`** (не 500), синхронна верифікація — помилку конфігурації.
- [ ] `email.notice` при вимкненій пошті (`mailConfig.enabled = false`): задача не ставиться, один лог
      — вхід, зміна пароля тощо не ламаються, як зараз.
- [ ] **`forgotPassword` — однаковий шлях для наявного й відсутнього акаунта** (захист від
      розрізнення за часом, [OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html#forgot-password-request)).
      Після перевірки лімітів запит **не** шукає користувача і не бере блокування: для непорожньої
      нормалізованої адреси він ставить `auth.password-reset-request` (`sensitive: true`, payload —
      адреса, `dedupe_key` — HMAC адреси) і відповідає `GENERIC_RESET_MESSAGE`; збій постановки —
      теж `GENERIC_RESET_MESSAGE` + лог (ADR 0004). Worker: `findByEmail` → немає акаунта чи адреси —
      `done` з `outcome: 'no_account'` без листа; є — `issueTokenLocked` з `afterIssue`, що ставить
      `email.password-reset` **і завершує саму `auth.password-reset-request` через
      `ctx.completeIn(tx)`** — видача токена, дочірній лист і `done` батьківської задачі в одній
      транзакції з перевіркою `claim_token`. Повтор після падіння не видає другого токена й не
      анулює перший. Неналаштована пошта — запит і далі
      `GENERIC_RESET_MESSAGE`, задача не ставиться (рішення за конфігурацією, не за акаунтом).
- [ ] **`void` прибрано** в решті місць: `issueTokenLocked` + `enqueue` await-яться до
      HTTP-відповіді — `email-verification-service.ts:420`, `auth-service.ts:249`,
      `auth-service.ts:1042` (`password-reset-service.ts:154` замінює задача вище). Після реєстрації
      й входу збій постановки логується і не ламає основну дію (користувач може повторити
      відправку).
- [ ] Синхронні `sendLinkVerificationEmail` (з `auth-service`) і OAuth-лист → постановка; відповідь —
      успіх постановки.
- [ ] Повторна відправка верифікації лишається під `throttlePolicies.resendVerificationUser`.
- [ ] Чотири повідомлення: `.catch`-виклик → `email.notice` (з `tx`, якщо поряд є транзакція, інакше
      після коміту, await-иться).

### Гарантії (приймання)

- **Що обіцяє успішна постановка:** закомічена задача переживає рестарт. Лист надсилається, якщо
  worker обробив задачу, поки лишаються спроби і токен ще чинний на момент перевірки; простій довший
  за TTL токена чи вичерпані спроби дають `skipped_stale` або `dead` без листа — користувач робить
  новий запит.
- **Публічне скидання пароля:** до відповіді закомічено запит на скидання (`auth.password-reset-request`)
  — однаково для наявного й відсутнього акаунта; worker атомарно видає токен і ставить лист.
- **Синхронна верифікація / OAuth-лист:** збій SMTP більше не визначає HTTP-відповідь, лист доходить
  із повтору.
- **Застарілий лист пропускається за станом на момент перевірки.** Гарантії «рівно один лист» немає:
  токен може бути анульований одразу після перевірки; два обробники (після перехоплення) можуть
  обидва побачити чинний токен; якщо SMTP прийняв лист, а `done` не зафіксовано, лист піде ще раз із
  тим самим одноразовим посиланням. Це записано в `mail.md` і ADR.
- **`dead`-лист із токеном** вручну не повторюється; новий лист — лише новим запитом (новий токен).

### Тести

- [ ] PG: `afterIssue` повертає `Result.err` → попередній токен чинний, нового токена й задачі немає;
      `afterIssue` кидає → те саме.
- [ ] PG: `forgotPassword` для наявної і відсутньої адреси — в обох випадках закомічено рівно одну
      задачу `auth.password-reset-request`, `userRepository.findByEmail` у запиті не викликається,
      блокування рядка немає; новий worker після «рестарту» видає токен і надсилає лист (наявна
      адреса) або завершує `no_account` (відсутня).
- [ ] Доказ у PR: медіана часу відповіді `forgotPassword` для наявної й відсутньої адреси (N ≥ 200
      локальних запитів кожного виду) — без вимірюваної різниці; якщо різниця є, вона фіксується й
      розбирається до злиття. Методика: кожен запит — **інша адреса** (заздалегідь створені акаунти
      для групи «наявна», унікальні неіснуючі — для «відсутня»), throttle піднято або вимкнено для
      прогону, черга порожня перед стартом — щоб обидві групи робили повноцінний INSERT у `jobs`, без
      раннього відсікання throttle чи `dedupe_key`; сценарій і результат — у `progress.md`.
- [ ] Worker пошти: throw транспорту → повтор; `Result.err` конфігурації → `dead`
      `mail_not_configured`; `Result.err` валідації → `dead` `invalid_message`; у `last_error` і логах
      `sensitive`-задачі — лише код, без тексту помилки SMTP.
- [ ] PG: збій **після** прийняття листа транспортом і до `done` → повторне надсилання
      (задокументований дубль).
- [ ] PG: транспорт кидає → HTTP 200 у верифікації, задача `pending` з `attempts = 1`; після
      `max_attempts` → `dead`, payload `null`.
- [ ] PG, **критичний:** worker падає одразу після коміту видачі токена (до будь-яких дій двигуна) →
      `auth.password-reset-request` уже `done`, повтору немає, токен #1 чинний, `email.password-reset`
      — рівно одна; перехоплена до коміту спроба (`claim_lost`) не лишає ні токена, ні листа.
- [ ] PG: **дедуплікація запиту** — два запити на ту саму адресу, поки перша
      `auth.password-reset-request` ще `pending` → одна задача (`{ enqueued: false }` на другому).
- [ ] PG: **`skipped_stale`** — перша `auth.password-reset-request` уже відпрацювала (токен #1 і
      `email.password-reset` #1 ще не надіслано) → другий запит → worker видає токен #2 (анулює #1) і
      ставить `email.password-reset` #2 → обробка #1 дає `skipped_stale`, #2 надіслано.
- [ ] PG: `queue:retry` для `dead`-задачі `email.password-reset` → відмова через очищений payload;
      новий запит створює новий токен і нову задачу.
- [ ] Вимкнена пошта: вхід і зміна пароля успішні, `email.notice` не поставлено; `forgotPassword`
      повертає `GENERIC_RESET_MESSAGE`, токен не видано, задачі немає.
- [ ] Профілі: `base` (без `oauth`) — `make check` зелений, `oauth.verify-link` не зареєстровано;
      `full` — зареєстровано.
- [ ] Документація: `mail.md`, `auth.md` (скидання й верифікація), `oauth.md`, `mfa.md`,
      `modules.md` (слот `queue-jobs`) — обидві локалі.

**Приймання:** `make check`; `make test-pg` з кількостями; `pnpm --filter frontend test:e2e`
(скидання пароля, верифікація); **`pnpm --filter frontend test:e2e:live`** — скидання пароля й
верифікація зі справжнім бекендом, чергою й тестовим SMTP; вручну з `make services-up ARGS="mailpit"` — лист скидання приходить
у Mailpit; зупинений Mailpit → верифікація не дає 500, після старту Mailpit лист доходить із повтору;
повторний запит скидання до надсилання першого → у Mailpit лише другий лист.

## feat-450. OpenAPI з контрактів (опційно)

Залежності: — (краще після feat-446/447). **Не реєструється, доки не з'явиться конкретний споживач**
(генерація клієнта, зовнішній інструмент); playground покриває перегляд. Зареєстровано 2026-12-15 на
явне прохання власника репозиторію (гілка `feat/feat-450-openapi`).

- [x] Розширити метадані маршруту: HTTP-статуси відповідей (зараз одна об'єднана схема виходу) і
      path-параметри з `:param` — у `serialize-routes.ts`, спільно для `/doc/routes`.
- [x] `vendor/routing/openapi.ts`: OpenAPI 3.1 з того самого результату, що й `/doc/routes`; схеми —
      JSON Schema з ArkType. WS — поза документом.
- [x] `securitySchemes`: сесійна cookie + заголовок CSRF; вимоги — з фактичних middleware маршруту,
      включно з успадкованими від групи.
- [x] `pnpm --filter backend openapi` пише `dist/openapi.json` (не комітиться).
- [x] **Відповідність маршрутам, а не лише валідність файла:** тести на прикладах — path-параметри,
      multipart-завантаження (аватар), успадковані middleware групи (`auth_guard`, `csrf_guard`),
      маршрут з кількома статусами відповіді; для кожного запит за документом проходить справжній
      маршрут (`raw-http.ts`), а відповідь відповідає описаній схемі. Плюс валідація файла проти
      схеми OpenAPI 3.1 — у `test`.
- [x] Документація: розділ у `routing.md` або окрема сторінка (обидві локалі).

**Приймання:** `make check`; тести відповідності для чотирьох категорій маршрутів вище.

## Відкриті питання

1. **Ключі черги** (реалізація шифрування — спільний secret box) — пропозиція: `QUEUE_PAYLOAD_KEYS`
   одним списком у форматі `MFA_ENCRYPTION_KEYS` і окремий стабільний `QUEUE_DEDUPE_KEY` для HMAC,
   перевірка в `validateRuntimeConfig()`, генерація як у `MFA_ENCRYPTION_KEYS`. Остаточно — в ADR
   (feat-448).
2. **`timestamp` UTC чи `timestamptz` для `jobs`** — пропозиція: конвенція проєкту (`timestamp` UTC +
   `clock_timestamp()`), щоб не мати двох режимів часу в схемі. Остаточно — в ADR.
3. **Worker в окремому процесі** — перший крок у процесі сервера; окремий процес — якщо знадобиться.
4. **Адмін-перегляд черги** (список `dead`, повтор з UI) — поза Ф5.
5. **feat-450** — була опційною до появи споживача; реалізується на явне прохання власника (2026-12-15).
6. **`SHUTDOWN_HTTP_DRAIN_MS`** — значення за замовчуванням (пропозиція: 5 с, у межах типового
   `stop_grace_period` контейнера) — в ADR черги.

## Приймання Ф5 загалом

- Запит на скидання пароля зберігається до відповіді однаковим шляхом для наявного й відсутнього
  акаунта й переживає рестарт; збій SMTP не визначає відповідь верифікації; лист із
  токеном, нечинним на момент перевірки, не надсилається; можливий дубль задокументовано; збій
  `afterIssue` (`Result.err` чи throw) відкочує видачу токена; профіль `base` без `oauth` працює
  (feat-449).
- Пізній результат worker'а, що втратив спробу, не змінює стан задачі; `attempts` не перевищує
  `max_attempts`; `vendor/queue` не імпортує `database/`; зупинка чекає активні HTTP-запити до
  закриття пулу (feat-448).
- Шість курсорних списків мають спільне ядро контракту й однакову семантику `nextCursor`; старий
  курсор → 400 `invalid_cursor`; старий параметр `before` → 400 однаково для чату й сповіщень; аудит не губить рядки з різницею в 1 мкс за будь-якого поясу сесії
  (feat-447).
- `reason` у HTTP- і WS-помилках — лише з каталогу, перевірено на фактичних виходах транспорту,
  включно з помилками HTTP- і WS-middleware, з однаковим результатом для контролера й middleware; фронтенд має
  запасний текст для невідомого коду (feat-446).
- Ручних `insert(users)` у PG-тестах немає поза списком винятків з причинами (feat-445).
