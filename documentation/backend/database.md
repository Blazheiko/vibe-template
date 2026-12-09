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

Параметри беруться з env-змінних `PGSQL_*` (див. [`.env.example`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/.env.example) та [Конфігурацію](/backend/configuration)):

| Змінна           | Приклад у `.env.example` |
| ---------------- | ------------------------ |
| `PGSQL_HOST`     | `127.0.0.1`              |
| `PGSQL_PORT`     | `5432`                   |
| `PGSQL_USER`     | `postgres`               |
| `PGSQL_PASSWORD` | `postgres`               |
| `PGSQL_DB_NAME`  | `vibe_template`          |
| `PGSQL_SSL`      | `false`                  |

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

**Часовий пояс.** Колонки дат оголошені як `timestamp` без часового поясу, і Drizzle трактує їх як UTC. Щоб значення, які ставить сама БД (`defaultNow()`, `now()`), теж були в UTC, `connectionOptions` задає `options: '-c TimeZone=UTC'` для головного пулу, пулу перевірки сесії і зʼєднання `/ready`; `db:seed` передає той самий параметр. Від поясу сервера PostgreSQL це не залежить.

**SQL-логування** Drizzle друкує кожен запит разом із параметрами, тобто з email, ідентифікаторами та всім, що передано параметром. Тому воно вимкнене в production-like середовищі ([`sql-logging.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/sql-logging.ts): `APP_IS_PRODUCTION=true` або `APP_ENV=prod`/`production`) і вмикається в решті.

Для `drizzle-kit` є окремий [`drizzle.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/drizzle.config.ts): він бере підключення з тієї ж `resolveDatabaseConfig()`, що й застосунок, `schema: "./src/database/schema.ts"`, `out: "./src/drizzle/migrations"`, таблиця журналу `drizzle.__drizzle_migrations`. Опції `strict` у drizzle-kit 1.0 немає.

## Схема та relations

Таблиці описано в одному файлі [`src/database/schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts) (`pgTable`, `pgEnum`, індекси, `customType`), наприклад `export const users = pgTable('users', { ... })`. Каталог `src/drizzle/` містить лише міграції; схема і relations живуть у `src/database`.

Зв'язки задаються через Relational Queries v2 у [`src/database/relations.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts):

```ts
export const relations = defineRelations(schema, (r) => ({
    users: {
        oauthAccounts: r.many.oauthAccounts({ from: r.users.id, to: r.oauthAccounts.userId }),
        // ...
    },
}))
```

Об'єкт `relations` передається в `drizzle({ relations })`, тож `db.query.<table>.findMany/findFirst` з `with` доступні. Однак наразі репозиторії їх не використовують — запити пишуться core query builder-ом, як у [`user-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/repositories/user/user-repository.ts):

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

Одноразові токени живуть у чотирьох таблицях з однаковою основою (`user_id`, `token_hash`, `expires_at`, `used_at`): `email_verifications`, `email_link_verifications` (`target_email`), `password_reset_tokens` (`target_email` — адреса, на яку пішов лист) і `oauth_link_verifications` (міграція `oauth_link_verifications`): pending-прив'язка OAuth-ідентичності до існуючого акаунта з профілем провайдера (`provider`, `provider_user_id`, `provider_email`, `provider_name`, `provider_avatar`), адресою акаунта на момент відправки (`target_email`) і хешем id браузерної сесії, з якої почався вхід (`session_binding_hash`). Токени провайдера не зберігаються. Див. [OAuth](/backend/oauth#прив-язка-за-email). У кожній із цих таблиць і в `sms_auth_challenges` є індекс `<table>_expires_at_idx`: задача [`auth-token-cleanup`](/backend/scheduler#задачі) бере з нього пачку рядків, прострочених понад `AUTH_TOKEN_RETENTION`, у порядку `expires_at` і видаляє її за первинним ключем.

Налаштування інтерфейсу користувача живуть у `user_preferences`, по рядку на користувача, окремо від `users`, бо рядок `users` читає кожна перевірка сесії. `NULL` у налаштуванні означає «вибору немає», а `revision` рахує зміни профілю; див. [Акаунт і профіль](/backend/account).

## pgvector

PostgreSQL має містити розширення [pgvector](https://github.com/pgvector/pgvector) (`vector`). Ця вимога **обов'язкова навіть тоді, коли AI не налаштовано**: тип `vector` використовує сама схема, тому без розширення не пройде ні `db:create`, ні початкова міграція.

### Навіщо потрібне розширення

Support AI відповідає на питання користувачів на основі бази знань (RAG: спершу знайти релевантні статті, потім передати їх у LLM як контекст). Шукати статті за ключовими словами погано: користувач формулює питання іншими словами, ніж автор статті. Тому пошук іде за змістом через embeddings, і для цього потрібна векторна арифметика в БД:

1. **Зберігання.** Кожна стаття в `support_knowledge_base` має колонку `embedding vector(1536)` ([`schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts), `customType` `vector1536`). У ній лежить вектор, який OpenAI embeddings (`text-embedding-3-small`, 1536 вимірів) повертає для тексту `title + content`. Вектор записується лише для тієї версії тексту (`content_version`), з якої його зроблено ([AI → Версія тексту](/backend/ai)).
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

| Місце                                                                                                                                                                 | Що робить                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [`create-database.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/db/create-database.ts)                                               | `CREATE EXTENSION IF NOT EXISTS vector` у цільовій БД                                                           |
| [`20261017193054_init/migration.sql`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261017193054_init/migration.sql) | колонка `"embedding" vector(1536)`; саме розширення міграція не створює                                         |
| [`support-knowledge-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts)   | `setEmbedding` (`::vector`, лише за поточного `content_version`), `clearEmbedding`, `searchByEmbedding` (`<=>`) |

### Що буде без розширення

- `db:create` падає на `CREATE EXTENSION IF NOT EXISTS vector` з помилкою на кшталт `extension "vector" is not available`.
- Якщо БД створено інакше, `db:migrate` падає на початковій міграції: `type "vector" does not exist`.

### Як отримати PostgreSQL з pgvector

- **Docker (локально):** образ `pgvector/pgvector`, наприклад `pgvector/pgvector:pg16` (його запускає `pnpm services:up`, див. [Сервіси через Docker Compose](/guide/getting-started#сервіси-через-docker-compose)). Звичайний образ `postgres` розширення не містить.
- **Встановлений PostgreSQL:** пакет pgvector для своєї версії PostgreSQL, наприклад `brew install pgvector` (Homebrew) або `postgresql-16-pgvector` (apt, репозиторій PGDG). Інші способи описано в [README pgvector](https://github.com/pgvector/pgvector#installation).
- **Керовані сервіси:** більшість хмарних PostgreSQL підтримують pgvector, але розширення треба дозволити або увімкнути за документацією провайдера.

`CREATE EXTENSION` може вимагати прав власника БД або суперкористувача. Якщо користувач з `PGSQL_USER` таких прав не має, адміністратор БД виконує команду один раз вручну, а `db:create` далі лише підтвердить наявність розширення (`IF NOT EXISTS`).

Перевірити, що розширення є:

```sql
SELECT extversion FROM pg_extension WHERE extname = 'vector';
```

### Обмеження поточної реалізації

- Розмірність колонки `1536` (`EMBEDDING_COLUMN_DIMENSIONS`); `OPENAI_EMBEDDING_DIMENSIONS` має з нею збігатися, інакше старт зупиняється. Інша модель або розмірність потребує міграції колонки й переіндексації статей.
- Векторного індексу (HNSW / IVFFlat) немає, тому пошук перебирає всі активні статті. Для бази знань підтримки на сотні статей цього достатньо; для більших обсягів варто додати індекс `USING hnsw (embedding vector_cosine_ops)` міграцією.

## Брендовані id

Id рядків — брендовані типи ([ADR 0007](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0007-branded-types.md), feat-263). Кожен оголошено в [`database/ids.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/ids.ts) один раз, значенням і типом з однією назвою (`export const NoteId = defineRowId('NoteId')` і `export type NoteId = RowIdOf<typeof NoteId>`; значення дає конструктори `NoteId.parse` / `NoteId.of`): (`UserId`, `OAuthAccountId`, `PasskeyId`, `TotpFactorId`, `OneTimeTokenRowId` для чотирьох таблиць одноразових токенів, `SmsChallengeId` — рядок-nanoid) і поставлено на колонки через `.$type<…>()`: `users.id` і кожна колонка з id користувача (`user_id`, `actor_user_id`, `target_user_id`) мають тип `UserId`. `$type` змінює лише тип TypeScript: SQL і міграції ті самі, `db:generate` не бачить змін. Схема імпортує бренди відносним `import type`, бо drizzle-kit завантажує її без `#`-аліасів; її runtime-імпорти — значення за замовчуванням, що створюють бренд: `newSessionToken` з `../app/domain/secrets.js` для `users.session_token` (feat-265) і `newSmsChallengeId` з `../app/domain/ids.js` для `sms_auth_challenges.id` (feat-273). Бренди мають усі таблиці (feat-264): id кожного рядка й зовнішні ключі на нього, хеші секретів і колонки email.

## Міграції

Міграції лежать у [`src/drizzle/migrations`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations) у форматі Drizzle 1.0 «тека на міграцію»: кожна тека `<timestamp>_<name>` містить `migration.sql` і `snapshot.json`. З `1.0.0-rc.5` snapshot інкрементальні (версія `9`): перша міграція зберігає повну схему (`ddl`), наступні — лише різницю (`deltas`). Snapshot старішого формату drizzle-kit не приймає і просить виконати `drizzle-kit up`; SQL міграцій ця конвертація не змінює:

| Міграція                                                                                                                                                                                                                        | Що робить                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261017193054_init`                                                                                                                                                                                                           | початкова схема                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| [`20261024152453_llm_usage_nullable`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261024152453_llm_usage_nullable/migration.sql)                                             | `llm_text_usage`: `prompt_tokens`, `completion_tokens`, `total_tokens` і `user_id` стають nullable (`NULL` = провайдер не повідомив usage / системний виклик без користувача), дефолти `0` прибрано; `llm_text_feature` отримує `SUPPORT_EMBEDDING`. Наявні рядки не змінюються. `ALTER TYPE … ADD VALUE` не відкочується простим `DROP`                                                                                                                      |
| [`20261024171546_drop_users_is_admin`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261024171546_drop_users_is_admin/migration.sql)                                           | `users`: `DROP COLUMN is_admin`. Ознака адміна — лише `role = 'admin'`. **Незворотна:** значення колонки втрачаються; перед застосуванням варто перевірити, що `is_admin` ніде не розходиться з `role` (`SELECT count(*) FROM users WHERE is_admin <> (role = 'admin')`)                                                                                                                                                                                      |
| [`20261101093458_support_client_message_id`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261101093458_support_client_message_id/migration.sql)                               | `support_chat_history`: колонка `client_message_id varchar(64)` і унікальний індекс `(user_id, client_message_id)`. Повторна відправка того самого повідомлення підтримки (після втраченої відповіді) не створює другий рядок (`onConflictDoNothing`)                                                                                                                                                                                                         |
| [`20261101113023_drop_oauth_tokens`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261101113023_drop_oauth_tokens/migration.sql)                                               | `oauth_accounts`: `DROP COLUMN access_token`, `refresh_token`. Токени провайдера не зберігаються. **Незворотна:** значення колонок втрачаються                                                                                                                                                                                                                                                                                                                |
| [`20261101124616_llm_usage_prompt_hash`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261101124616_llm_usage_prompt_hash/migration.sql)                                       | `llm_text_usage`: колонки `prompt_sha256 varchar(64)` і `prompt_chars integer` (nullable). Хеш і довжина промпту лишаються після того, як `llm:purge-prompts` очищає текст; для старих рядків їх заповнює сам purge                                                                                                                                                                                                                                           |
| [`20261102053350_llm_usage_set_null_support_history_index`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261102053350_llm_usage_set_null_support_history_index/migration.sql) | `llm_text_usage.user_id`: зовнішній ключ `ON DELETE SET NULL` замість `CASCADE`, тож журнал usage (токени, вартість) переживає видалення акаунта, а рядок більше не пов'язаний з людиною; текст промпту, якщо він зберігався, прибирає `llm:purge-prompts` за віком. `support_chat_history`: індекс `(user_id, created_at)` замінює `(user_id)`; історія чату, на відміну від usage, як і раніше видаляється разом з користувачем                             |
| [`20261103055308_oauth_link_verifications`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261103055308_oauth_link_verifications/migration.sql)                                 | нова таблиця `oauth_link_verifications` (одноразові токени прив'язки OAuth до існуючого акаунта, `ON DELETE CASCADE` від `users`, індекс `(user_id, provider)`, `UNIQUE token_hash`) і колонка `password_reset_tokens.target_email` — адреса, на яку пішов лист ([Схема та relations](#схема-та-relations))                                                                                                                                                   |
| [`20261104143331_kb_content_version`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261104143331_kb_content_version/migration.sql)                                             | `support_knowledge_base`: `content_version integer NOT NULL DEFAULT 1`. Версія зростає зі зміною тексту статті, і embedding зберігається лише для версії, з якої його порахували: індексація старого тексту, що завершилась останньою, нічого не пише                                                                                                                                                                                                         |
| [`20261104165815_llm_usage_status`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261104165815_llm_usage_status/migration.sql)                                                 | `llm_text_usage`: enum `status` (`completed` / `aborted` / `failed`, default `completed`) і `tokens_estimated boolean NOT NULL DEFAULT false`. Рядок пишеться для кожного виклику, що стартував, і оцінка токенів позначена ([AI → Облік використання](/backend/ai))                                                                                                                                                                                          |
| [`20261111120018_sms_challenge_drop_send_count`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261111120018_sms_challenge_drop_send_count/migration.sql)                       | `sms_auth_challenges`: `DROP COLUMN send_count`. Колонку ніхто не писав і не читав (завжди `1`); ліміт повторних SMS тримає `resend_available_at` і бюджет SMS. Значення не потрібні, втрат немає                                                                                                                                                                                                                                                             |
| [`20261118183215_auth_token_expires_at_idx`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261118183215_auth_token_expires_at_idx/migration.sql)                               | Індекси `expires_at` для `email_verifications`, `email_link_verifications`, `password_reset_tokens` і `oauth_link_verifications` (у `sms_auth_challenges` він уже був): задача `auth-token-cleanup` бере пачку прострочених рядків з індексу, не перебираючи таблицю                                                                                                                                                                                          |
| [`20261119123718_llm_usage_prompt_text_idx`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261119123718_llm_usage_prompt_text_idx/migration.sql)                               | `llm_text_usage`: частковий індекс `llm_text_usage_prompt_text_created_at_idx` на `(created_at, id)` `WHERE final_prompt <> ''`. Задача `llm-prompt-retention` проходить його курсором пачками рядків, де текст промпту ще є. `CREATE INDEX` без `CONCURRENTLY`: на час побудови блокує запис у таблицю (на 3 млн рядків — близько 10 с); на великій наявній таблиці створіть індекс заздалегідь `CREATE INDEX CONCURRENTLY` з тим самим іменем і визначенням |
| [`20261119141051_user_preferences`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261119141051_user_preferences/migration.sql)                                                 | нова порожня таблиця `user_preferences` (рядок на користувача, первинний ключ `user_id` з `ON DELETE CASCADE` від `users`): `locale`, `time_zone`, `theme`, `color_theme`, `font_size`, усі nullable, `revision bigint NOT NULL` без значення за замовчуванням, `updated_at`; `CHECK` на `theme`, `color_theme`, `font_size` (14–20) і `revision >= 1`. Нічого в неї не переноситься ([Акаунт і профіль](/backend/account))                                   |

Таблиця `audit_events` (feat-235) має перший написаний вручну тригер у міграціях, `audit_events_no_update`: snapshot Drizzle його не знає, тож міграція, що перестворює таблицю, додає його знову. Див. [Журнал дій](/backend/audit-log).

Таблиці `notifications` і `notification_preferences` (feat-236) — історія сповіщень користувача і його налаштування каналів за категоріями; `CHECK` колонок `kind`, `category` і `channel` будуються з каталогу `shared/notifications`, тож новий вид потребує нової міграції. Та сама міграція прибрала `push_subscriptions.notification_types`. Див. [Центр сповіщень](/backend/notifications).

## Скрипти

Запускаються в пакеті backend (`pnpm --filter ./packages/backend <script>`):

| Скрипт           | Команда                           | Що робить                                                                                                                                                                                                                          |
| ---------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db:create`      | `tsx src/db/create-database.ts`   | підключається до БД `postgres`, створює `PGSQL_DB_NAME`, якщо її немає, і виконує `CREATE EXTENSION IF NOT EXISTS vector` ([код](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/db/create-database.ts)) |
| `db:create:prod` | `node dist/db/create-database.js` | те саме зі зібраного коду                                                                                                                                                                                                          |
| `db:generate`    | `drizzle-kit generate`            | генерує нову теку міграції з різниці між схемою та snapshot                                                                                                                                                                        |
| `db:migrate`     | `drizzle-kit migrate`             | застосовує невиконані міграції                                                                                                                                                                                                     |
| `db:studio`      | `drizzle-kit studio`              | веб-інтерфейс Drizzle Studio                                                                                                                                                                                                       |
| `db:seed`        | `tsx src/db/seed.ts`              | ідемпотентно вставляє початкові промпти, з `--demo` — ще й demo-акаунти, див. [Seed](#seed) ([код](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/db/seed.ts))                                          |
| `db:seed:prod`   | `node dist/db/seed.js`            | те саме зі зібраного коду                                                                                                                                                                                                          |

## Seed

`db:seed` можна запускати повторно: наявні рядки він пропускає й нічого не перезаписує. Усе виконується в одній транзакції, тож при помилці в БД не залишається нічого, а команда завершується з кодом 1. Логіка — у [`src/db/seed/run-seed.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/db/seed/run-seed.ts); довідкові дані модулів сіють їхні сіди зі слота `seed` у [`module-seeds.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/db/seed/module-seeds.ts), першими, у тій самій транзакції (промпти — сід модуля `ai`, [`modules/ai/seed.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/ai/seed.ts)).

| Що                                                                                                  | Коли            | Повторний запуск                                                                        |
| --------------------------------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------- |
| Промпти `SUPPORT_SYSTEM`, `SUPPORT_FIRST_CHAT`, `SUPPORT_QUERY_TRANSLATION` у `llm_system_prompts`  | завжди          | `ON CONFLICT (type) DO NOTHING`: промпти, відредаговані в адмінці, лишаються як є       |
| Адмін (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`) і, опційно, звичайний користувач (`SEED_USER_*`) | лише з `--demo` | наявний користувач (пошук за `LOWER(email)`) пропускається; пароль і роль не змінюються |

- Тексти промптів беруться з тих самих defaults, що й runtime-fallback сервісів ([`config/support.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/support.ts)), тому перший seed не змінює поведінку AI. Без рядків у таблиці AI працює на цих fallback, але адмінка не може змінити промпт: `UPDATE` не створює відсутній рядок.
- Від `APP_ENV` seed не залежить: без `--demo` акаунти не створюються в жодному середовищі. З `--demo` у production-like середовищі виводиться попередження.
- Email нормалізується (`trim().toLowerCase()`), пароль хешується `hashPassword` з `metautil`, `email_verified_at` = поточний час.
- Якщо `SEED_ADMIN_EMAIL` уже належить користувачу з `role = 'user'`, seed завершується успішно з попередженням `exists_without_admin_role`: роль автоматично не підвищується.
- Ідемпотентність гарантована для послідовних запусків. Наявність користувача перевіряється `SELECT` перед `INSERT`, тому з двох одночасних запусків `--demo` один може впасти на unique-індексі email. Транзакція тоді відкочується, і повторний запуск завершується успішно.
- Помилка виводиться без SQL-параметрів, `detail` і тексту pg-помилки, бо там можуть бути email, хеш пароля й `session_token`. Виводяться лише назва помилки та поля `code`, `constraint`, `table`, `column`; текст лишається тільки для системних помилок на кшталт `ECONNREFUSED` ([`describe-error.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/db/seed/describe-error.ts)).
- Звіт виводить для кожного запису `inserted` або `skipped (<причина>)`: `already_exists`, `exists_without_admin_role`, `missing_credentials`, `demo_disabled`.

::: info Кеш промптів
Backend читає промпти на старті (`promptService.load()` у старті модуля `ai`, [`modules/ai/startup.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/ai/startup.ts), зі слота `startup` у [`src/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/index.ts)) і перечитує їх у фоні, коли кеш старший за `PROMPT_CACHE_TTL_MS` (60 с за замовчуванням, [`prompt-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/prompts/prompt-service.ts)). Промпти, вставлені seed під час роботи backend, з'являються без перезапуску — із затримкою до TTL.
:::

### Перший адмін у production

Demo-сценарій для production не призначений. Варіанти:

1. Зареєструватися звичайним способом і підвищити роль вручну:

    ```sql
    UPDATE users SET role = 'admin' WHERE LOWER(email) = '<admin-email>';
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

Клієнт `ioredis` створюється в [`src/database/redis.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/redis.ts) з конфігу `#config/redis.js` (`REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_PREFIX`). Його використовують сховище сесій ([`redis-session-storage.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/redis-session-storage.ts)), WS-автентифікація, скидання пароля та тротлінг автентифікації. Докладніше — [Автентифікація](/backend/auth).

Клієнт відмовляє швидко, а не зависає: без offline queue і повторів, з таймаутом команди `REDIS_COMMAND_TIMEOUT_MS` (500 мс); коли Redis недоступний, запити отримують `503 service_unavailable`. Контракт і обмеження — [Відмова Redis](/backend/security#відмова-redis).
