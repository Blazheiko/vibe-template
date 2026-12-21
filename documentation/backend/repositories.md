---
sidebar:
    group: backend
    order: 80
---

# Репозиторії

Репозиторій — це **шар доступу до даних**: єдине місце, де (за задумом) пишеться SQL через Drizzle. Кожен репозиторій відповідає за одну таблицю чи тісно пов'язану групу таблиць і надає сервісам набір іменованих операцій — `findById`, `findByEmail`, `create`, `markUsed` — замість сирих запитів.

## Навіщо потрібен цей шар

- **SQL в одному місці.** Сервіс говорить мовою домену («знайди користувача за email»), а не мовою запитів. Коли змінюється схема, індекс чи спосіб пошуку (наприклад, `LOWER(email)`), правиться один метод репозиторію, а не всі сервіси.
- **Типи з схеми.** Типи рядків (`UserRow`, `UserInsert`) виводяться з таблиць Drizzle через `InferSelectModel` / `InferInsertModel`, тому зміна колонки одразу підсвічує всі місця використання.
- **Тестованість сервісів.** Сервіси імпортують репозиторій з модуля, що ним володіє (`#app/shared/user/user-repository.js`, `./support-repository.js`), тож у тестах цей модуль легко замінити `vi.mock` і перевіряти бізнес-логіку без PostgreSQL.
- **Чітка відповідальність.** Репозиторій не приймає бізнес-рішень, не логує і не загортає помилки в `Result` — він лише читає й пише дані. Рішення «що робити, якщо запису немає» приймає сервіс.
- **Оптимізація запитів у одному місці.** Пагінація, агрегати в SQL, пакетне підтягування пов'язаних даних без N+1, pgvector-пошук — усе це деталі реалізації, сховані за простим методом.

Про схему БД і міграції — [База даних](/backend/database).

```mermaid
flowchart LR
    R[Router + middleware] --> C[Controller]
    C --> S[Service]
    S --> Repo[Repository]
    Repo --> DB[(PostgreSQL)]
    S --> T[Transformer]
    T --> DTO[DTO]
    S -->|AppResult| C
    C --> Resp[HTTP / WS response]
```

## Структура

Репозиторій лежить у власника: спільні — у доменах [`app/shared/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared) (`user/`, `auth/`, `audit/`, `communication/`), репозиторії модуля — у його папці (`app/modules/ai/usage/`). Репозиторій фічі лежить у її папці `app/features/<назва>/` (наприклад, [`support-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-repository.ts)), і його імпортують лише сервіси цієї фічі. Кожен модуль експортує **об'єкт-літерал** (не клас) з async-методами, часто типізований інтерфейсом, наприклад `export const userRepository: IUserRepository = { ... }` у [user-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts).

Спільного barrel немає: репозиторій і його типи (`UserRow`, `AuditEventRow`, …) імпортують з його файлу. Шар визначається суфіксом `-repository.ts`; які шари можуть його імпортувати, перевіряє [`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts).

## Доступ до БД

Кожен репозиторій імпортує єдиний інстанс Drizzle і таблиці зі схеми:

<!-- snippet: packages/backend/src/app/shared/user/user-repository.ts -->

```ts
import { db } from '#database/db.js'
import { users } from '#database/schema.js'
import type { InferInsertModel, InferSelectModel, SQL } from 'drizzle-orm'
export type UserRow = InferSelectModel<typeof users>
export type UserInsert = InferInsertModel<typeof users>
```

Типи рядків виводяться з таблиць через `InferSelectModel` / `InferInsertModel`, а типи оновлень — через `Partial<Pick<...>>` ([user-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts)).

### Транзакції

Кілька записів, які мають відбутися разом або не відбутися взагалі, сервіс виконує через `withTransaction` ([transaction.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/transaction.ts)): вона відкриває транзакцію Drizzle, комітить, коли колбек повернувся, і відкочує, коли він кинув помилку. Репозиторні методи, які можуть входити в таку транзакцію, приймають останнім необовʼязковим аргументом `executor` (`DbExecutor`: `db` або `tx`); без нього працюють на `db`. Так влаштовані методи запису більшості репозиторіїв: `userRepository.update` / `updateIfSessionToken`, `userPreferencesRepository.applyPatch`, у репозиторіях токенів — `create`, `invalidatePendingByUserId` і `markUsed`, а також журнал аудиту, фактори MFA й черга задач; повний перелік дає пошук `DbExecutor` у файлах `*-repository.ts`. `userRepository.lockById(id, tx)` читає рядок користувача з `FOR UPDATE`: усі потоки, що споживають одноразовий токен або видають його, беруть це блокування першим і тому для одного користувача йдуть по черзі.

`withTransaction`, типи `DbExecutor` / `DbTransaction`, `isUniqueViolation` / `isServerRejection` ([db-errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/db-errors.ts)) і `readClockTimestamp` ([db-clock.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/db-clock.ts), годинник бази, яким журнал аудиту позначає свої події) — не репозиторії: вони лежать поруч із клієнтом у `src/database/` і імпортуються своїм шляхом (`#database/transaction.js`, `#database/db-errors.js`, `#database/db-clock.js`), ніколи через barrel. Вони не видають ні клієнта, ні таблиць, тож сервіс, що відкриває транзакцію, так і не торкається `db`.

```ts
// блокування → перевірка → споживання → дія → інвалідація решти (one-time-token.ts)
const outcome = await runTokenTransaction(passwordResetRepository, token, {
    apply: (user, tx) => userRepository.update(user.id, { password, sessionToken }, tx),
    invalidate: [passwordResetRepository],
})
// outcome.kind: 'applied' | 'unusable' (used / expired) | 'rejected' (check відмовив) | 'user_missing'
// збій транзакції кидається; унікальний індекс читає isUniqueViolation (database/db-errors.ts)
```

## Типові методи та повернені значення

- **`create`** — `db.insert(...).values(...).returning()`; якщо рядок не повернувся, кидається `Error` (`"Failed to create user"`). Поля `createdAt`/`updatedAt` виставляє сам репозиторій.
- **`findBy*`** — `select().from().where().limit(1).then((rows) => rows.at(0))`; відсутність запису — це `undefined`, а не `null` і не виняток.
- **`update` / `delete`** — повертають оновлений рядок (`UserRow | undefined`) або `boolean`.
- Репозиторії повертають **сирі рядки Drizzle** (`bigint` id, `Date`) або вузькі проєкції (`AdminUserListRow` з `select({ id, name, ... })`). Вони не повертають `Result`, а збій БД кидають. Порушення унікального індексу, яке означає бізнес-результат, сервіс розпізнає через [`isUniqueViolation`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/db-errors.ts): Drizzle загортає помилку pg у `DrizzleQueryError`, і код `23505` лежить у `cause`. Сервіс викликає репозиторії без обгортки ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)), наприклад `await userRepository.findById(...)` у [main-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/main-service.ts).

- Id у сигнатурах брендовані (`UserId`, `PasskeyId`, …; [ADR 0007](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0007-branded-types.md)), і власник іде першим: `rename(userId, id, name)`, `deleteForUser(userId, id, tx)`. Переставлені id різних таблиць не компілюються; два id одного бренду (адміністратор і цільовий користувач) передаються об'єктом-параметром.

## Патерни запитів

| Патерн                                                                                               | Приклад                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Динамічний `WHERE` з масиву `SQL[]` + `and(...)`                                                     | `listAdminUsers` у [user-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts), `buildHistoryWhereClause` у [user-online-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/communication/user-online-repository.ts)                                                                                                                                      |
| Пагінація `limit`/`offset`                                                                           | `findText` у [llm-usage-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/ai/usage/llm-usage-repository.ts), `findAll` у [support-knowledge-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts)                                                                                                                                     |
| Курсорна сторінка: `limit + 1` рядків після `keysetAfter`, паралельний `count()` через `Promise.all` | `listAdminUsers` (`Promise.all` у самому репозиторії); `listHistory` і `countHistory` репозиторій дає окремо, а паралельно їх запускає [`admin-online-history-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/admin/admin-online-history-service.ts) (див. [Пагінація](#pagination))                                                                                                                                          |
| Фрагменти `sql`                                                                                      | регістронезалежний пошук `LOWER(email)`, атомарний інкремент `attemptCount + 1` (`consumeAttempt`) у [sms-auth-challenge-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/sms-auth-challenge-repository.ts), `count(*)` у `getTextStats`                                                                                                                                                                                  |
| pgvector                                                                                             | `setEmbedding` і `clearEmbedding` — звичайний `update().set()` (вектор як літерал `[…]` з умовою `content_version = version`, `NULL` разом з `updatedAt` одним запитом); `searchByEmbedding` — `db.execute` з оператором `<=>` і `::vector`, колонки й таблиця підставляються з об'єктів схеми, а не рядками; у [support-knowledge-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts) |

Join один: `userPreferencesRepository.findProfileByUserId` читає ім'я з `users` і налаштування через `leftJoin(userPreferences, …)` ([user-preferences-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-preferences-repository.ts)). Власну транзакцію мають два методи, що замінюють файл: `userRepository.replaceAvatarIfSessionToken` і `supportKnowledgeRepository.replaceScreenshot` блокують рядок `FOR UPDATE` і повертають ключ, який замінили. Upsert (`onConflictDoUpdate` / `onConflictDoNothing`): `userPreferencesRepository.applyPatch` (створює рядок налаштувань або оновлює його і збільшує `revision`), `notificationPreferenceRepository` ([notification-preference-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/notification-preference-repository.ts)), постановка задачі в чергу з ключем дедуплікації (`dedupeKey`) ([queue-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/queue/queue-repository.ts)) і, у модулі `support`, `supportRepository.addUserMessageOnce` (за `(user_id, client_message_id)`). Пов'язані дані підтягуються окремим запитом на всю вибірку, а не на кожен рядок; приклад з модуля `push`: `findByUserIdWithLogs` у [push-subscription-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-repository.ts) бере підписки, а потім одним запитом до 5 останніх логів кожної через `row_number() over (partition by subscription_id order by sent_at desc, id desc)` ([push-notification-log-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-notification-log-repository.ts)). Агрегати рахуються в SQL (`count(case …)`), а не в JS.

Фрагмент pgvector-пошуку (модуль `support`, `searchByEmbedding`):

<!-- snippet: packages/backend/src/app/features/support/support-knowledge-repository.ts -->

```ts
const kb = supportKnowledgeBase
    // …
    sql`
        SELECT ${kb.id} AS id, ${kb.title} AS title, ${kb.content} AS content,
               ${kb.screenshotKey} AS screenshot_key, ${kb.screenshotMime} AS screenshot_mime,
               ${kb.embedding} <=> ${toVectorLiteral(queryVector)}::vector AS distance
        FROM ${kb}
        WHERE ${kb.isActive} = true
          AND ${kb.embedding} IS NOT NULL
          // …
        ORDER BY distance ASC
        LIMIT ${limit}
    `,
```

Результат `db.execute` вручну мапиться в camelCase і нормалізує `id`/`distance`, які можуть прийти рядками. Для роботи потрібне розширення pgvector, див. [База даних → pgvector](/backend/database#pgvector).

## Пагінація {#pagination}

Список, що росте під час читання або довгий, гортається **курсором** (keyset): наступна сторінка починається після останнього рядка попередньої, тож рядок, доданий чи видалений тим часом, не зсуває й не повторює сторінку. Так працюють шість списків: журнал аудиту, адмінський список користувачів, історія підключень, сповіщення, сесії акаунта й історія чату підтримки; [генератор ресурсу](/backend/gen-resource) пише свій список так само. Сторінки зі зсувом (`page`, `limit`: `OffsetPageFields` у [common.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/query/common.ts)) лишаються для невеликих списків, які читають за номером сторінки (журнал використання AI, база знань).

**Запит.** `cursorPageQueryFields({ defaultLimit, maxLimit })` дає `cursor?` (1–512 символів, інших перевірок у схемі немає) і `limit`. Схема навмисно перевіряє лише довжину: алфавіт, версію й вміст курсора перевіряє бекенд, коли його декодує, тож сміття чи старий курсор дає `400` з `reason`, а не `422 validation_failed` без нього. Курсор довший за 512 — `422 validation_failed`.

| Список                 | Маршрут                     | `limit`                | Розширення відповіді |
| ---------------------- | --------------------------- | ---------------------- | -------------------- |
| Журнал аудиту          | `GET /admin/audit-events`   | 1–200, типово 50       | —                    |
| Користувачі (адмін)    | `GET /admin/users`          | 1–200, типово 50       | `total`              |
| Історія підключень     | `GET /admin/history-online` | 1–200, типово 50       | `total`              |
| Сповіщення             | `GET /notifications`        | 1–50, типово 20        | `unreadCount`        |
| Сесії                  | `GET /account/sessions`     | немає (50 на сторінку) | `current`            |
| Історія чату підтримки | `GET /support/chat/history` | 1–100, типово 50       | —                    |

Сесії не приймають `limit`: сторінку обмежують її розмір і те, скільки членів Redis-індексу може переглянути один запит (див. [Акаунт → Активні сесії](/backend/account)).

**Відповідь.** Спільне ядро `{ status: 'success', items, nextCursor }` (`CursorPage<T>` і `cursorPageSchema(item, extra?)` у [cursor-page.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/cursor-page.ts)) плюс поля списку (таблиця вище). `nextCursor: null` — список вичерпано. Будь-яке інше значення — питати далі з ним, **навіть якщо сторінка коротша за `limit` чи порожня** (індекс сесій може містити прострочені записи); клієнт зупиняється лише на `null`. `total` — кількість усіх збігів фільтрів, однакова на кожній сторінці.

**Курсор.** Непрозорий текст `v1.<payload>`: payload — base64url JSON-масиву з тегу списку (`notifications`, `admin-users`, …) і частин ключа останнього рядка сторінки, текстом, тож нічого не втрачає точності (id `bigint`, `timestamp` PostgreSQL з мікросекундами). [`vendor/utils/db/keyset.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/db/keyset.ts) містить чисті функції: `encodeCursor(format, parts)`, `decodeCursor(text, format, parse)` з окремим для кожного списку форматом `<list>.<version>` (`notifications.v1`) (`null` на будь-яке відхилення: немає префікса, інша версія, payload — не канонічний base64url масиву рядків, тег іншого списку, частини відкидає `parse`) і `takePage(rows, limit, keyOf)` над `limit + 1` рядками в порядку ключа. SQL-умову `(a, b) < (x, y)` будує `keysetAfter(columns, values)` у [`app/shared/db/keyset-sql.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/db/keyset-sql.ts): один напрямок для всіх колонок, кожне значення приведене до типу своєї колонки (`${id}::bigint`, `${text}::timestamp`). Id — остання частина ключа, тож рядки з однаковим першим ключем (той самий `occurred_at`) теж упорядковані, і на межі сторінки жоден не губиться й не повторюється. Жоден список не пише власного кодека курсора.

**Ключ з кількох частин** (мітка часу й id, як у журналі аудиту). Еталон — `AUDIT_CURSOR_FORMAT` (`audit-events.v1`) у [`audit-events-query-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/admin/audit-events-query-service.ts) і запит у [`audit-events-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/audit/audit-events-repository.ts):

- репозиторій вибирає мітку часу текстом, `` occurredAt: sql<string>`${t.occurredAt}::text` ``, а не як `Date`: так курсор несе мікросекунди PostgreSQL, яких `Date` не має. Формат `YYYY-MM-DD HH:MM:SS[.ffffff]` тримає `DateStyle=ISO` з'єднання ([База даних → Підключення](/backend/database#підключення), «Часовий пояс»);
- `onePart(<Name>Id.parse)` розбирає лише курсор з одного id, тож список пише власний `parse(parts)` для `decodeCursor`: рівно дві частини, мітка часу за регулярним виразом і як справжня дата, id через `<Name>Id.parse`, інакше `null` (`auditPositionOf`): сміття стає `400 invalid_cursor`, а не `500` з бази;
- умова — ``keysetAfter([t.occurredAt, t.id], [sql`${cursor.occurredAt}::timestamp`, sql`${cursor.id}::bigint`])``, а `encodeCursor(format, [occurredAt, String(id)])` пише частини в тому самому порядку.

**Невалідний чи старий курсор** (без префікса, інша версія, сміття, курсор іншого списку) → `decodeCursor` дає `null` → **`400 bad_request` з `reason: invalid_cursor`**. Фронтенд на цей `reason` читає першу сторінку знову ([`cursor-page.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/cursor-page.ts)).

## Redis

Redis-репозиторіїв немає: усі модулі `*-repository.ts` працюють лише з PostgreSQL. Redis використовується напряму з сервісів і WS-шару — [auth-throttle-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/auth-throttle-service.ts) (Lua `INCR`+`PEXPIRE`, ключ `auth:throttle:*`), [generate-ws-token-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/generate-ws-token-service.ts) (`SET … EX`), [ws-session-auth.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-session-auth.ts) (`auth:ws:*`).

TTL ставиться лише через функції [redis-ttl.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/redis/redis-ttl.ts): `setWithTtlSeconds` (`EX`) бере `Seconds`, `setIfAbsentWithTtlMs` (`PX … NX`) бере `Milliseconds`, а `secondsArg` / `msArg` передають TTL у Lua-скрипт. ioredis типізує TTL голим числом, тож без них тривалість у чужих одиницях компілювалася б; ESLint відхиляє `setex`, `pexpire`, `expire`, `getex` і `set(…, 'EX' | 'PX', …)` в усьому бекенді, разом із сесійним шаром `vendor/`.

## Репозиторії за доменами

Методи кожного репозиторію видно в його файлі (інтерфейс на початку файлу) і в IDE; тут — де що лежить.

| Домен                                                                | Файли                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Користувач і його налаштування                                       | [`user-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts), [`user-preferences-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-preferences-repository.ts)                                                                                                                                                                                                                                                                                                                                                                       |
| Одноразові токени (скидання пароля, підтвердження й прив'язка пошти) | [`token-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/token-repository.ts) (`createTokenRepository`), [`password-reset-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/password-reset-repository.ts), [`email-verification-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/email-verification-repository.ts), [`email-link-verification-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/email-link-verification-repository.ts) |
| Вхід за SMS                                                          | [`sms-auth-challenge-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/sms-auth-challenge-repository.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Другий фактор                                                        | [`totp-factor-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/totp-factor-repository.ts), [`webauthn-credential-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/webauthn-credential-repository.ts), [`recovery-code-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/recovery-code-repository.ts)                                                                                                                                                                                           |
| Очищення прострочених рядків                                         | [`expired-rows-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/expired-rows-repository.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Журнал аудиту                                                        | [`audit-events-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/audit/audit-events-repository.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Історія підключень                                                   | [`user-online-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/communication/user-online-repository.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Черга задач                                                          | [`queue-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/queue/queue-repository.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Сповіщення                                                           | [`notification-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/notification-repository.ts), [`notification-preference-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/notification-preference-repository.ts)                                                                                                                                                                                                                                                                                                                   |
| Перевірка готовності                                                 | [`health-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/health-repository.ts) (`SELECT 1`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

::: info Модуль
Репозиторії модулів є лише в проєкті з цим модулем: `oauth` — [`oauth-account-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-account-repository.ts), [`oauth-link-verification-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-link-verification-repository.ts); `push` — [`push-subscription-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-repository.ts), [`push-notification-log-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-notification-log-repository.ts); `ai` — [`llm-usage-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/ai/usage/llm-usage-repository.ts), [`prompt-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/prompts/prompt-repository.ts); `support` — [`support-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-repository.ts), [`support-knowledge-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts).
:::

## Правила

- У репозиторіях — лише доступ до даних: побудова запитів, проставлення `createdAt`/`updatedAt`. Бізнес-рішення (перевірка сесії, коди помилок) — у сервісах.
- Одноразовий токен (скидання пароля, підтвердження пошти, привʼязка пошти) споживається атомарно: `markUsed` — це `UPDATE … SET used_at = clock_timestamp() WHERE id = ? AND used_at IS NULL AND expires_at > clock_timestamp() RETURNING *`, тож із двох паралельних запитів з одним токеном рядок отримує лише один (інший — `undefined`). `clock_timestamp()`, а не `now()`: `now()` фіксується на початку транзакції, і токен, що прострочився, поки транзакція чекала блокування, пройшов би перевірку. Прострочений токен, знайдений до транзакції, позначає використаним `burn`.
- Транзакцію токена веде один helper, `runTokenTransaction` у [`one-time-token.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/one-time-token.ts): блокування користувача → `check` рядка (відмова споживає токен і більше нічого не змінює) → споживання → `apply` (зміна пароля, підтвердження, нова пошта) → інвалідація решти pending-токенів користувача в переданих таблицях за `user_id`, **без** винятку за `id` (id різних таблиць не повʼязані, а спожитий токен уже не pending). Збій після запису відкочує все, посилання лишається придатним. Видача — `issueTokenLocked`: під тим самим блокуванням перевірка рядка, інвалідація попередніх і вставка нового в одній транзакції, тож два паралельні запити лишають рівно один чинний токен. Задачу листа ставить у [чергу](/backend/queue) хук `afterIssue` у тій самій транзакції (його передає [`issueTokenWithEmail`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/queued-email-service.ts)), тож збій постановки відкочує і новий токен, і інвалідацію попередніх: попереднє посилання лишається чинним. Сам лист надсилає worker після commit.
- Чотири репозиторії токенів — один і той самий [`createTokenRepository`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/token-repository.ts) над чотирма таблицями (їх не зливали: міграція без виграшу); `oauthLinkVerificationRepository` додає до нього `invalidatePendingByUserIdAndProvider`.
- Репозиторії не логують: `completeBySocketUuid` повертає `false`, а попередження «no record found on disconnect» пише `userOnlineService`.
- Репозиторії викликаються лише з сервісів; контролери, middleware і WS-координатор ідуть через сервіси.

## Тестування

Репозиторії перевіряють інтеграційні тести `*.pg.test.ts` проти справжнього PostgreSQL поруч із кодом (наприклад, [`support-repository.pg.test.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-repository.pg.test.ts), `oauth-account-repository.pg.test.ts`, `support-knowledge.pg.test.ts`, `llm-usage.pg.test.ts`, `push-data.pg.test.ts`; запуск — `pnpm --filter backend test:pg`, див. [Тестування](/backend/testing)) і unit-тест [`push-subscription-repository.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-repository.spec.ts), що мокає `#database/db.js`. У тестах сервісів репозиторій мокають через `vi.mock` його власного модуля, наприклад `#app/shared/user/user-repository.js` (сервіс, що відкриває транзакцію, мокає ще й `#database/transaction.js`, наприклад `withTransaction: (work) => work({})`, як у [one-time-token.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/one-time-token.spec.ts)), а сервіс фічі в `app/features/<name>/` — свого модуля репозиторію, як у [push-subscription-service.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts):

<!-- snippet: packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts -->

```ts
vi.mock('./push-subscription-repository.js', () => ({
    pushSubscriptionRepository: pushSubscriptionRepositoryMock,
}))
```

Так само мокаються репозиторії в `auth-service.spec.ts`, `main-service.spec.ts` (модуль репозиторію), `support-service.spec.ts`, `knowledge-base-service.spec.ts` (модуль фічі) та інших. Оскільки сервіси, що звертаються до `db` напряму, обходять цей мок, для них доведеться мокати `#database/db.js`.

## Суміжні шари

- [Контролери](/backend/controllers) — HTTP/WS-адаптери: приймають запит і віддають відповідь.
- [Сервіси](/backend/services) — бізнес-логіка, повертають `AppResult<T>`.
- [Репозиторії](/backend/repositories) — єдине місце, де пишеться SQL.
- [Трансформери](/backend/transformers) — перетворення рядків БД на публічні DTO.

Загальна схема — [Архітектура](/backend/architecture), покроковий приклад — [Додавання фічі](/backend/adding-a-feature).
