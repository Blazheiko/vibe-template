---
sidebar:
    group: backend
    order: 150
---

# База даних

Бекенд працює з PostgreSQL через Drizzle ORM. Пакети `drizzle-orm` і `drizzle-kit` закріплені на релізі-кандидаті `1.0.0-rc.5` у [`packages/backend/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json); оновлювати їх слід разом і на ту саму точну версію. Драйвер — `pg` (`node-postgres`). Redis використовується окремо — як сховище сесій та для тротлінгу.

## Коротко на прикладі: додати колонку

**Задача:** нотатки з туторіалу [Як додати фічу](/backend/adding-a-feature) треба вміти закріплювати.

1. Додайте поле в таблицю в `packages/backend/src/database/schema.ts`:

    ```ts
    pinned: boolean('pinned').notNull().default(false),
    ```

2. Згенеруйте міграцію (база для цього не потрібна):

    ```bash
    pnpm --filter backend db:generate --name add_notes_pinned
    ```

    ```sql
    -- src/drizzle/migrations/<timestamp>_add_notes_pinned/migration.sql
    ALTER TABLE "notes" ADD COLUMN "pinned" boolean DEFAULT false NOT NULL;
    ```

3. Застосуйте її: `pnpm --filter backend db:migrate`.

**Результат:** колонка є в базі, а тип `NoteRow` у репозиторії сам отримав поле `pinned: boolean`, бо виводиться зі схеми. `pnpm typecheck` покаже місця, де нове поле треба врахувати, наприклад у transformer, якщо віддаєте його клієнту.

`DEFAULT false` тут важливий: без default і з `notNull()` міграція впаде на таблиці, де вже є рядки. Міграції комітьте разом зі зміною `schema.ts`. Нижче описано підключення, схему, міграції і seed детально.

## Підключення

Параметри беруться з env-змінних `PGSQL_*` (див. [Конфігурацію](/backend/configuration#база-даних)). З'єднання — у [`.env.example`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/.env.example), шифрування `PGSQL_SSL` — у [`.env.optional.example`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/.env.optional.example):

| Змінна           | Значення в шаблоні |
| ---------------- | ------------------ |
| `PGSQL_HOST`     | `127.0.0.1`        |
| `PGSQL_PORT`     | `5432`             |
| `PGSQL_USER`     | `postgres`         |
| `PGSQL_PASSWORD` | `postgres`         |
| `PGSQL_DB_NAME`  | `vibe_template`    |
| `PGSQL_SSL`      | `false`            |

Runtime-конфіг — [`src/config/database.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/database.ts); пул і клієнт Drizzle створюються в [`src/database/db.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/db.ts):

```ts
const pool = new pg.Pool({
    ...connectionOptions, // host, port, ..., ssl: toPgSsl(PGSQL_SSL)
    max: 10,
    connectionTimeoutMillis: 2000,
    statement_timeout: databasePoolConfig.queryTimeoutMs, // DB_QUERY_TIMEOUT_MS, 10000
    query_timeout: databasePoolConfig.queryTimeoutMs + QUERY_TIMEOUT_GRACE_MS, // + 500
})

const db = drizzle({
    client: pool,
    relations,
    logger: sqlLoggingEnabled(appConfig), // !appConfig.isProductionLike
})
```

**Таймаут запитів.** Кожен запит основного пулу обмежений `DB_QUERY_TIMEOUT_MS` (за замовчуванням 10 с): сервер скасовує його (`statement_timeout`, SQLSTATE `57014`) і зʼєднання лишається робочим; якщо сервер не відповідає взагалі, через 500 мс спрацьовує `query_timeout` драйвера і `pg-pool` знищує зʼєднання. Без цього запит, що завис, тримав би зʼєднання пулу назавжди. Перевірка сесії і `GET /ready` ходять через власні зʼєднання з коротшими дедлайнами ([`session-check-db.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/session-check-db.ts), [`readiness-probe.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/readiness-probe.ts)).

**Шифрування з'єднання (`PGSQL_SSL`).** Параметри підключення спільні для головного пулу, пулу перевірки сесії, зʼєднання `/ready`, `drizzle-kit`, `db:create` і `db:seed` ([`pool-options.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/pool-options.ts)), тож значення діє скрізь одразу. `false` (за замовчуванням) — без TLS; `true` — TLS із перевіркою сертифіката сервера; `require` — TLS без перевірки сертифіката (шифрування без автентичності сервера, як `sslmode=require` у libpq). Будь-яке інше значення — помилка старту, а не мовчазний відкат на незашифроване з'єднання. У production-like середовищі з `PGSQL_SSL=false` на старті логується попередження (керована БД без TLS — ризик; для БД у довіреній приватній мережі це свідомий вибір).

**Часовий пояс.** Колонки дат оголошені як `timestamp` без часового поясу, і Drizzle трактує їх як UTC. Щоб значення, які ставить сама БД (`defaultNow()`, `now()`), теж були в UTC, `connectionOptions` задає `options: '-c TimeZone=UTC -c DateStyle=ISO'` для головного пулу, пулу перевірки сесії і зʼєднання `/ready`; `db:seed` передає той самий пояс. Від поясу сервера PostgreSQL це не залежить. `DateStyle=ISO` тримає мітку часу, надруковану текстом (`::text`: штамп і курсор аудиту), у вигляді `YYYY-MM-DD HH:MM:SS[.ffffff]` незалежно від `DateStyle` сервера.

**SQL-логування** Drizzle друкує кожен запит разом із параметрами, тобто з email, ідентифікаторами та всім, що передано параметром. Тому воно вимкнене в production-like середовищі ([`sql-logging.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/sql-logging.ts): `APP_IS_PRODUCTION=true` або `APP_ENV=prod`/`production`) і вмикається в решті.

Для `drizzle-kit` є окремий [`drizzle.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/drizzle.config.ts): він бере підключення з тієї ж `resolveDatabaseConfig()`, що й застосунок, `schema: ["./src/database/schema.ts", "./src/database/modules/*.ts"]` (базові таблиці й таблиці кожного встановленого модуля), `out: "./src/drizzle/migrations"`, таблиця журналу `drizzle.__drizzle_migrations`. Опції `strict` у drizzle-kit 1.0 немає.

## Схема та relations

Базові таблиці описано в [`src/database/schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts) (`pgTable`, `pgEnum`, індекси, `customType`), наприклад `export const users = pgTable('users', { ... })`. Таблиці [модуля](/backend/modules) лежать у його власному файлі `src/database/modules/<name>.ts` ([`ai.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/modules/ai.ts): промпти й облік LLM; [`support.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/modules/support.ts): база знань і історія чату), їх створює міграція модуля; у проєкті без модуля немає ні файлу, ні міграції. Імпортують цей файл лише сам модуль і модуль, що його потребує; [`relations.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts) містить зв'язки лише базових таблиць (модуль читає свої таблиці через query builder). Каталог `src/drizzle/` містить лише міграції; схема і relations живуть у `src/database`.

Зв'язки задаються через Relational Queries v2 у [`src/database/relations.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts):

```ts
export const relations = defineRelations(schema, (r) => ({
    users: {
        emailVerifications: r.many.emailVerifications({
            from: r.users.id,
            to: r.emailVerifications.userId,
        }),
        // ...
    },
}))
```

Об'єкт `relations` передається в `drizzle({ relations })`, тож `db.query.<table>.findMany/findFirst` з `with` доступні. Однак наразі репозиторії їх не використовують — запити пишуться core query builder-ом, як у [`user-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts):

```ts
async findById(id) {
  return await db
    .select()
    .from(users)
    .where(eq(users.id, id))
    .limit(1)
    .then((rows) => rows.at(0));
},
```

Типи рядків виводяться через `InferSelectModel<typeof users>` / `InferInsertModel<typeof users>`. Транзакції сервіси відкривають через `withTransaction` (див. [Репозиторії](/backend/repositories#транзакціі)).

Одноразові токени живуть у таблицях з однаковою основою (`user_id`, `token_hash`, `expires_at`, `used_at`): `email_verifications`, `email_link_verifications` (`target_email`), `password_reset_tokens` (`target_email` — адреса, на яку пішов лист) і, з модулем `oauth`, `oauth_link_verifications` (`database/modules/oauth.ts`, міграція модуля): pending-прив'язка OAuth-ідентичності до існуючого акаунта з профілем провайдера (`provider`, `provider_user_id`, `provider_email`, `provider_name`, `provider_avatar`), адресою акаунта на момент відправки (`target_email`) і хешем id браузерної сесії, з якої почався вхід (`session_binding_hash`). Токени провайдера не зберігаються. Див. [OAuth](/backend/oauth#прив-язка-за-email). У кожній із цих таблиць і в `sms_auth_challenges` є індекс `<table>_expires_at_idx`: задача [`auth-token-cleanup`](/backend/scheduler#задачі) бере з нього пачку рядків, прострочених понад `AUTH_TOKEN_RETENTION`, у порядку `expires_at` і видаляє її за первинним ключем.

Налаштування інтерфейсу користувача живуть у `user_preferences`, по рядку на користувача, окремо від `users`, бо рядок `users` читає кожна перевірка сесії. `NULL` у налаштуванні означає «вибору немає», а `revision` рахує зміни профілю; див. [Акаунт і профіль](/backend/account).

## Черга задач (`jobs`)

Таблиця [черги задач](/backend/queue) (`jobs` у [`schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts), міграція `…_queue_jobs`). Час — `timestamp(6)` без поясу в UTC, як у решті схеми; SQL черги пише його з `(clock_timestamp() AT TIME ZONE 'UTC')`.

| Колонка          | Тип                       | Що зберігає                                                                                         |
| ---------------- | ------------------------- | --------------------------------------------------------------------------------------------------- |
| `id`             | `bigserial`               | id задачі (`QueueJobRowId`)                                                                         |
| `name`           | `varchar(100)`            | тип задачі (`email.password-reset`)                                                                 |
| `payload`        | `jsonb`, nullable         | payload; для `sensitive` — `{ "v": 1, "ct": "<base64>" }`; `NULL` у `sensitive` після `done`/`dead` |
| `sensitive`      | `boolean`                 | payload зашифровано й очищається після завершення                                                   |
| `payload_key_id` | `varchar(16)`, nullable   | id ключа `QUEUE_PAYLOAD_KEYS`, яким зашифровано payload                                             |
| `status`         | `varchar(16)`             | `pending`, `running`, `done`, `dead` (CHECK)                                                        |
| `claim_token`    | `uuid`, nullable          | власник поточної спроби; є лише в `running` (CHECK разом з `locked_until`)                          |
| `attempts`       | `integer`                 | розпочаті спроби, `0 ≤ attempts ≤ max_attempts` (CHECK)                                             |
| `max_attempts`   | `integer`                 | усього спроб, з `defineQueueJob`                                                                    |
| `timeout_ms`     | `integer`                 | таймаут спроби, з `defineQueueJob`: один claim бере задачі з різними таймаутами                     |
| `run_at`         | `timestamp(6)`            | не раніше цього моменту                                                                             |
| `locked_until`   | `timestamp(6)`, nullable  | кінець спроби (`timeout_ms` + запас); після нього reap повертає рядок                               |
| `last_error`     | `varchar(1000)`, nullable | код (і для звичайних типів — повідомлення через `scrub-error`) останньої невдачі                    |
| `dedupe_key`     | `varchar(200)`, nullable  | ключ дедуплікації (HMAC для персональних даних); `NULL` після `done`/`dead`                         |
| `created_at`     | `timestamp(6)`            | момент постановки                                                                                   |
| `finished_at`    | `timestamp(6)`, nullable  | момент `done`/`dead`                                                                                |

Індекси часткові: `jobs_pending_run_at_idx` (`run_at` для `pending`, claim), `jobs_running_locked_until_idx` (`locked_until` для `running`, reap), `jobs_finished_at_idx` (`finished_at` для `done`/`dead`, [`queue-jobs-retention`](/backend/scheduler#задачі)) і унікальний `jobs_name_dedupe_key_open_idx` (`(name, dedupe_key)` для відкритих задач з ключем).

## pgvector

Розширення [pgvector](https://github.com/pgvector/pgvector) (`vector`) — вимога модуля `support`, а не бази. Його ставить міграція модуля (`20261209155933_support_module`): перші її оператори — власний SQL модуля [`app/modules/support/pgvector.sql`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/support/pgvector.sql), далі таблиці `support_*`. `db:create` і базові міграції розширень не створюють і проходять на звичайному `postgres:16`. Поки модуль `support` є в проєкті (у шаблоні — так), сервер PostgreSQL мусить мати pgvector **навіть тоді, коли AI не налаштовано**: без нього `db:migrate` зупиниться на міграції модуля. Образ локального PostgreSQL задає `POSTGRES_IMAGE` ([Конфігурація](/backend/configuration)). Рішення й перехід локальних БД — [ADR 0008](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0008-module-migrations-split.md).

### Навіщо потрібне розширення

Support AI відповідає на питання користувачів на основі бази знань (RAG: спершу знайти релевантні статті, потім передати їх у LLM як контекст). Шукати статті за ключовими словами погано: користувач формулює питання іншими словами, ніж автор статті. Тому пошук іде за змістом через embeddings, і для цього потрібна векторна арифметика в БД:

1. **Зберігання.** Кожна стаття в `support_knowledge_base` має колонку `embedding vector(1536)` ([`modules/support.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/modules/support.ts), `customType` `vector1536`). У ній лежить вектор, який OpenAI embeddings (`text-embedding-3-small`, 1536 вимірів) повертає для тексту `title + content`. Вектор записується лише для тієї версії тексту (`content_version`), з якої його зроблено ([AI → Версія тексту](/backend/ai)).
2. **Пошук.** Питання користувача перекладається англійською, перетворюється на вектор тим самим способом, і БД шукає найближчі статті за косинусною відстанню, оператором `<=>` з pgvector ([`searchByEmbedding`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts)):

    ```sql
    SELECT id, title, content, embedding <=> $1::vector AS distance
    FROM support_knowledge_base
    WHERE is_active = true AND embedding IS NOT NULL
    ORDER BY distance ASC
    LIMIT 5;
    ```

3. **Відповідь.** Знайдені статті підставляються в system prompt замість `{context}`, і LLM відповідає лише на їх основі.

Без pgvector довелося б тримати вектори в окремій векторній БД (ще один сервіс, синхронізація з PostgreSQL) або завантажувати всі вектори в застосунок і рахувати відстань у JavaScript. pgvector дає пошук в одному SQL-запиті поруч з рештою даних статті, з транзакціями й бекапами PostgreSQL. Повний сценарій описано на сторінці [AI](/backend/ai#support-ai-і-база-знань).

### Де це видно в коді

| Місце                                                                                                                                                                                     | Що робить                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [`app/modules/support/pgvector.sql`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/support/pgvector.sql)                                          | DO-блок перевірки pgvector (див. нижче), потім `CREATE EXTENSION IF NOT EXISTS vector`                          |
| [`20261209155933_support_module/migration.sql`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261209155933_support_module/migration.sql) | починається з цього SQL, далі таблиці модуля, зокрема колонка `"embedding" vector(1536)`                        |
| [`support-knowledge-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts)                       | `setEmbedding` (`::vector`, лише за поточного `content_version`), `clearEmbedding`, `searchByEmbedding` (`<=>`) |

### Що буде без розширення

`db:create` і базові міграції проходять. `db:migrate` зупиняється на міграції модуля `support` до створення його таблиць: DO-блок розрізняє три випадки й піднімає помилку з підказкою (`HINT`):

| Випадок                                                                                                           | Що бачить `db:migrate`                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. `vector` немає в `pg_available_extensions` (на сервері немає файлів розширення, напр. звичайний `postgres:16`) | `support module: the PostgreSQL server has no pgvector extension …`; підказка — образ з pgvector (`POSTGRES_IMAGE=pgvector/pgvector:1.0.0-pg16-trixie`) або встановити pgvector на сервер |
| 2. Розширення доступне, не встановлене в цій БД, і роль `PGSQL_USER` не може його встановити                      | `support module: role "…" may not install the vector extension in database "…"`; підказка — попросити адміністратора БД виконати `CREATE EXTENSION vector` у цій БД                       |
| 3. `vector` уже встановлено в БД або роль може його встановити                                                    | міграція проходить                                                                                                                                                                        |

Випадок 2 перевіряється спробою `CREATE EXTENSION` у підтранзакції, тож право визначає сам сервер (зокрема на керованих БД, де адмін-роль не суперкористувач). Усі три випадки покриває [`pgvector-migration.pg.test.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/support/pgvector-migration.pg.test.ts).

### Як отримати PostgreSQL з pgvector

- **Docker (локально):** образ `pgvector/pgvector`, наприклад `pgvector/pgvector:1.0.0-pg16-trixie` — значення `POSTGRES_IMAGE`, з яким `pnpm services:up` запускає PostgreSQL (див. [Сервіси через Docker Compose](/guide/services#сервіси-через-docker-compose)). Звичайний образ `postgres` розширення не містить. Зміна образу на тому самому томі (`postgres:16` → `pgvector/pgvector:1.0.0-pg16-trixie`) зберігає дані: перевірено, що `pgvector/pgvector:1.0.0-pg16-trixie` відкриває том `postgres:16` і `CREATE EXTENSION vector` проходить. Обидва образи мають бути на одній базі Debian: тег шаблону закріплено на trixie (`1.0.0-pg16-trixie`), і `postgres:16` теж на trixie; образ на bookworm пише попередження `collation version mismatch`, тож перед переходом — `docker pull`.
- **Встановлений PostgreSQL:** пакет pgvector для своєї версії PostgreSQL, наприклад `brew install pgvector` (Homebrew) або `postgresql-16-pgvector` (apt, репозиторій PGDG). Інші способи описано в [README pgvector](https://github.com/pgvector/pgvector#installation).
- **Керовані сервіси:** більшість хмарних PostgreSQL підтримують pgvector, але розширення треба дозволити або увімкнути за документацією провайдера. У проєкті з `postgres: external` [`pnpm template:add support`](/guide/template-add) перевіряє ті самі три випадки в цій БД до будь-якого запису.

pgvector — не trusted-розширення, тож `CREATE EXTENSION vector` потребує суперкористувача (або адмін-ролі керованого сервісу). Якщо роль з `PGSQL_USER` таких прав не має (випадок 2), адміністратор БД виконує `CREATE EXTENSION vector` у цільовій БД один раз вручну; міграція модуля далі бачить встановлене розширення й проходить.

Перевірити, що розширення є:

```sql
SELECT extversion FROM pg_extension WHERE extname = 'vector';
```

### Обмеження поточної реалізації

- Розмірність колонки `1536` (`EMBEDDING_COLUMN_DIMENSIONS`); `OPENAI_EMBEDDING_DIMENSIONS` має з нею збігатися, інакше старт зупиняється. Інша модель або розмірність потребує міграції колонки й переіндексації статей.
- Векторного індексу (HNSW / IVFFlat) немає, тому пошук перебирає всі активні статті. Для бази знань підтримки на сотні статей цього достатньо; для більших обсягів варто додати індекс `USING hnsw (embedding vector_cosine_ops)` міграцією.

## Брендовані id

Id рядків — брендовані типи ([ADR 0007](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0007-branded-types.md), feat-263). Кожен оголошено в [`database/ids.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/ids.ts) один раз, значенням і типом з однією назвою (`export const NoteId = defineRowId('NoteId')` і `export type NoteId = RowIdOf<typeof NoteId>`; значення дає конструктори `NoteId.parse` / `NoteId.of`): (`UserId`, `OAuthAccountId`, `PasskeyId`, `TotpFactorId`, `OneTimeTokenRowId` для чотирьох таблиць одноразових токенів, `SmsChallengeId` — рядок-nanoid) і поставлено на колонки через `.$type<…>()`: `users.id` і кожна колонка з id користувача (`user_id`, `actor_user_id`, `target_user_id`) мають тип `UserId`. `$type` змінює лише тип TypeScript: SQL і міграції ті самі, `db:generate` не бачить змін. Схема імпортує бренди відносним `import type`, бо drizzle-kit завантажує її без `#`-аліасів; її runtime-імпорти — значення за замовчуванням, що створюють бренд: `newSessionToken` з `../app/shared/domain/secrets.js` для `users.session_token` (feat-265) і `newSmsChallengeId` з `../app/shared/domain/ids.js` для `sms_auth_challenges.id` (feat-273). Бренди мають усі таблиці (feat-264): id кожного рядка й зовнішні ключі на нього, хеші секретів і колонки email.

## Міграції

Міграції лежать у [`src/drizzle/migrations`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations) у форматі Drizzle 1.0 «тека на міграцію»: кожна тека `<timestamp>_<name>` містить `migration.sql` і `snapshot.json`. З `1.0.0-rc.5` snapshot інкрементальні (версія `9`): перша міграція зберігає повну схему (`ddl`), наступні — лише різницю (`deltas`). Snapshot старішого формату drizzle-kit не приймає і просить виконати `drizzle-kit up`; SQL міграцій ця конвертація не змінює:

| Міграція                                                                                                                                                            | Що робить                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`20261017193054_init`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261017193054_init/migration.sql)             | уся базова схема (без таблиць модулів), згенерована drizzle-kit з `database/schema.ts`, плюс написаний вручну тригер `audit_events_no_update`. 13 базових міграцій 2026-10-17…2026-11-22 одноразово стиснуто в неї ([ADR 0008](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0008-module-migrations-split.md), доповнення feat-412); їхня історія — у Git. |
| [`20261215100042_queue_jobs`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261215100042_queue_jobs/migration.sql) | таблиця `jobs` [черги задач](/backend/queue) з шістьма `CHECK` (статус, спроби, максимум спроб, таймаут, claim, ключ payload) і чотирма частковими індексами ([Черга задач](#черга-задач-jobs), feat-448). Базова міграція: вона йде після міграцій модулів, бо створена пізніше.                                                                                          |

Таблиці модулів створюють міграції модулів, по одній на модуль, з кінцевої схеми; у ланцюжку вони стоять за датою створення, тож базова міграція, створена пізніше (`…_queue_jobs`), іде після них ([ADR 0008](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0008-module-migrations-split.md), feat-399):

- [`20261209155931_ai_module`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261209155931_ai_module/migration.sql) — модуль `ai`: enum `llm_prompt_type`, `llm_text_feature`, `llm_text_usage_status`, таблиці `llm_system_prompts`, `llm_text_usage` з індексами (зокрема частковий `llm_text_usage_prompt_text_created_at_idx` для `llm-prompt-retention`) і зовнішніми ключами (`llm_text_usage.user_id` — `ON DELETE SET NULL`: журнал usage переживає видалення акаунта);
- [`20261209155933_support_module`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261209155933_support_module/migration.sql) — модуль `support`: власний SQL з pgvector ([pgvector](#pgvector)), enum `chat_role`, таблиці `support_chat_history` (унікальний індекс `(user_id, client_message_id)` проти дубля при повторній відправці) і `support_knowledge_base` (`embedding vector(1536)`, `content_version`);
- [`20261210105340_oauth_module`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261210105340_oauth_module/migration.sql) — модуль `oauth`: таблиці `oauth_accounts` (`UNIQUE (provider, provider_user_id)`) і `oauth_link_verifications` (одноразові токени прив'язки до існуючого акаунта, `UNIQUE token_hash`, індекси `(user_id, provider)` і `expires_at`), обидві з `ON DELETE CASCADE` від `users` (feat-406, доповнення ADR 0008).;
- [`20261210121522_push_module`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261210121522_push_module/migration.sql) — модуль `push`: enum `push_notification_status`, таблиці `push_subscriptions` (`UNIQUE endpoint`, `ON DELETE CASCADE` від `users`) і `push_notifications_log` (`user_id` і `subscription_id` — `ON DELETE SET NULL`: журнал переживає акаунт і підписку) з індексами (feat-407, доповнення ADR 0008).

Базові міграції цих таблиць не торкаються (перевіряє `app/modules/support/pgvector-sql.spec.ts`). Ролі `support_operator`, `kb_editor`, `user_admin` enum `user_role` — базові (частина політики доступу). Локальну БД, яка застосувала ланцюжок до feat-399 (або до feat-406 / feat-407 — таблиці `oauth` і `push`, або до feat-412 — стискання базових міграцій), треба перестворити (видалити БД, потім `make db-create db-migrate db-seed ARGS=--demo`): журнал міграцій з новим ланцюжком не збігається.

Таблиця `audit_events` (feat-235) має написаний вручну тригер (у кінці `…_init`), `audit_events_no_update`: snapshot Drizzle його не знає, тож міграція, що перестворює таблицю, додає його знову. Див. [Журнал дій](/backend/audit-log).

Таблиці `notifications` і `notification_preferences` (feat-236) — історія сповіщень користувача і його налаштування каналів за категоріями; `CHECK` колонок `kind`, `category` і `channel` будуються з каталогу `shared/notifications`, тож новий вид потребує нової міграції. Таблиця `push_subscriptions` (модуль `push`) колонки `notification_types` не має: міграція модуля створює її без неї (видалення, яке несла `notification_center`, прибрано у feat-407). Див. [Центр сповіщень](/backend/notifications).

## Скрипти

Запускаються в пакеті backend (`pnpm --filter ./packages/backend <script>`):

| Скрипт           | Команда                                    | Що робить                                                                                                                                                                                                                                               |
| ---------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db:create`      | `tsx src/scripts/create-database.ts`       | підключається до БД `postgres`, створює `PGSQL_DB_NAME`, якщо її немає; розширень не створює (pgvector ставить міграція модуля `support`) ([код](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/create-database.ts)) |
| `db:create:prod` | `node dist/scripts/create-database.js`     | те саме зі зібраного коду                                                                                                                                                                                                                               |
| `db:generate`    | `drizzle-kit generate`                     | генерує нову теку міграції з різниці між схемою та snapshot                                                                                                                                                                                             |
| `db:check-drift` | `tsx src/scripts/check-migration-drift.ts` | перевіряє, що Drizzle-схема не розходиться зі знімками міграцій; БД не потрібна ([код](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/check-migration-drift.ts))                                                     |
| `db:migrate`     | `drizzle-kit migrate`                      | застосовує невиконані міграції                                                                                                                                                                                                                          |
| `db:studio`      | `drizzle-kit studio`                       | веб-інтерфейс Drizzle Studio                                                                                                                                                                                                                            |
| `db:seed`        | `tsx src/scripts/seed.ts`                  | ідемпотентно вставляє початкові промпти, з `--demo` — ще й demo-акаунти, див. [Seed](#seed) ([код](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/seed.ts))                                                          |
| `db:seed:prod`   | `node dist/scripts/seed.js`                | те саме зі зібраного коду                                                                                                                                                                                                                               |

## Seed

`db:seed` можна запускати повторно: наявні рядки він пропускає й нічого не перезаписує. Усе виконується в одній транзакції, тож при помилці в БД не залишається нічого, а команда завершується з кодом 1. Логіка — у [`src/scripts/seed/run-seed.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/seed/run-seed.ts); довідкові дані модулів сіють їхні сіди зі слота `seed` у [`module-seeds.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/seed/module-seeds.ts), першими, у тій самій транзакції (промпти — сід модуля `support`, [`modules/support/seed.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/support/seed.ts): це промпти чату підтримки, а таблиця промптів — модуля `ai`).

| Що                                                                                                  | Коли            | Повторний запуск                                                                        |
| --------------------------------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------- |
| Промпти `SUPPORT_SYSTEM`, `SUPPORT_FIRST_CHAT`, `SUPPORT_QUERY_TRANSLATION` у `llm_system_prompts`  | завжди          | `ON CONFLICT (type) DO NOTHING`: промпти, відредаговані в адмінці, лишаються як є       |
| Адмін (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`) і, опційно, звичайний користувач (`SEED_USER_*`) | лише з `--demo` | наявний користувач (пошук за `LOWER(email)`) пропускається; пароль і роль не змінюються |

- Тексти промптів беруться з тих самих defaults, що й runtime-fallback сервісів ([`config/support.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/support.ts)), тому перший seed не змінює поведінку AI. Без рядків у таблиці AI працює на цих fallback, але адмінка не може змінити промпт: `UPDATE` не створює відсутній рядок.
- Від `APP_ENV` seed не залежить: без `--demo` акаунти не створюються в жодному середовищі. З `--demo` у production-like середовищі виводиться попередження.
- Email нормалізується (`trim().toLowerCase()`), пароль хешується `hashPassword` з `metautil`, `email_verified_at` = поточний час.
- Якщо `SEED_ADMIN_EMAIL` уже належить користувачу з `role = 'user'`, seed завершується успішно з попередженням `exists_without_admin_role`: роль автоматично не підвищується.
- Ідемпотентність гарантована для послідовних запусків. Наявність користувача перевіряється `SELECT` перед `INSERT`, тому з двох одночасних запусків `--demo` один може впасти на unique-індексі email. Транзакція тоді відкочується, і повторний запуск завершується успішно.
- Помилка виводиться без SQL-параметрів, `detail` і тексту pg-помилки, бо там можуть бути email, хеш пароля й `session_token`. Виводяться лише назва помилки та поля `code`, `constraint`, `table`, `column`; текст лишається тільки для системних помилок на кшталт `ECONNREFUSED` ([`describe-error.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/seed/describe-error.ts)).
- Звіт виводить для кожного запису `inserted` або `skipped (<причина>)`: `already_exists`, `exists_without_admin_role`, `missing_credentials`, `demo_disabled`.

::: info Кеш промптів
Backend читає промпти на старті (`promptService.load()` у старті модуля `ai`, [`modules/ai/startup.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/ai/startup.ts), зі слота `startup` у [`src/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/index.ts)) і перечитує їх у фоні, коли кеш старший за `PROMPT_CACHE_TTL_MS` (60 с за замовчуванням, [`prompt-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/prompts/prompt-service.ts)). Промпти, вставлені seed під час роботи backend, з'являються без перезапуску — із затримкою до TTL.
:::

### Перший адмін у production

Demo-сценарій для production не призначений. Варіанти:

1. Зареєструватися звичайним способом (підтвердивши email і налаштувавши другий фактор, якщо `MFA_REQUIRED_FOR_STAFF=true`) та видати роль штатним CLI (записує подію в журнал дій і розсилає інстансам `user_role_changed`, див. [Скрипти](/reference/scripts#backend)):

    ```bash
    pnpm --filter backend user:set-role --email <admin-email> --role admin
    ```

2. Разово виконати `pnpm db:seed:prod --demo` з тимчасово заданими `SEED_ADMIN_EMAIL` і `SEED_ADMIN_PASSWORD`, а потім одразу прибрати їх з оточення.

## Як змінити схему

```mermaid
flowchart LR
  A[Редагувати schema.ts] --> B[Оновити relations.ts]
  B --> C[pnpm db:generate]
  C --> D[Переглянути migration.sql]
  D --> E[pnpm db:migrate]
  E --> F[Репозиторій + тести]
```

1. Змініть таблиці в `src/database/schema.ts`; для нових зв'язків — `relations.ts`.
2. `db:generate` створить нову теку в `src/drizzle/migrations`; перевірте SQL вручну.
3. `db:migrate` застосує її до локальної БД.
4. Додайте методи у відповідний репозиторій (див. [Архітектуру](/backend/architecture) і [Додавання фічі](/backend/adding-a-feature)).

## Redis

Клієнт `ioredis` створюється в [`src/database/redis.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/redis.ts) з конфігу `#config/redis.js` (`REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_PREFIX`). Він лінивий: імпорт модуля нічого не відкриває, а процес, якому потрібен Redis, відкриває з'єднання через `connectMainRedis()` (сервер на старті, `src/index.ts`, і кожен CLI, що працює з Redis); далі клієнт перепідключається у фоні. Його використовують сховище сесій ([`redis-session-storage.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/redis-session-storage.ts)), WS-автентифікація, скидання пароля та тротлінг автентифікації. Докладніше — [Автентифікація](/backend/auth).

Клієнт відмовляє швидко, а не зависає: без offline queue і повторів, з таймаутом команди `REDIS_COMMAND_TIMEOUT_MS` (500 мс); коли Redis недоступний, запити отримують `503 service_unavailable`. Контракт і обмеження — [Відмова Redis](/backend/security#відмова-redis).
