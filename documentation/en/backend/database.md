---
sidebar:
    group: backend
    order: 150
---

# Database

The backend works with PostgreSQL through Drizzle ORM. The `drizzle-orm` and `drizzle-kit` packages are pinned to the release candidate `1.0.0-rc.5` in [`packages/backend/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json); upgrade them together and to the same exact version. The driver is `pg` (`node-postgres`). Redis is used separately — as a session store and for throttling.

## In brief, by example: adding a column

**Task:** the notes from the [How to add a feature](/en/backend/adding-a-feature) tutorial need to be pinnable.

1. Add the field to the table in `packages/backend/src/database/schema.ts`:

    ```ts
    pinned: boolean('pinned').notNull().default(false),
    ```

2. Generate a migration (no database is needed for this):

    ```bash
    pnpm --filter backend db:generate --name add_notes_pinned
    ```

    ```sql
    -- src/drizzle/migrations/<timestamp>_add_notes_pinned/migration.sql
    ALTER TABLE "notes" ADD COLUMN "pinned" boolean DEFAULT false NOT NULL;
    ```

3. Apply it: `pnpm --filter backend db:migrate`.

**Result:** the column exists in the database, and the `NoteRow` type in the repository got the field `pinned: boolean` by itself, because it is inferred from the schema. `pnpm typecheck` will show the places where the new field needs to be handled, for example in the transformer, if you return it to the client.

`DEFAULT false` matters here: without a default and with `notNull()`, the migration would fail on a table that already has rows. Commit migrations together with the `schema.ts` change. The connection, schema, migrations and seed are described in detail below.

## Connection

The parameters come from the `PGSQL_*` env variables (see [Configuration](/en/backend/configuration#database)). The connection is in [`.env.example`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/.env.example), the `PGSQL_SSL` encryption in [`.env.optional.example`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/.env.optional.example):

| Variable         | Value in the template |
| ---------------- | --------------------- |
| `PGSQL_HOST`     | `127.0.0.1`           |
| `PGSQL_PORT`     | `5432`                |
| `PGSQL_USER`     | `postgres`            |
| `PGSQL_PASSWORD` | `postgres`            |
| `PGSQL_DB_NAME`  | `vibe_template`       |
| `PGSQL_SSL`      | `false`               |

The runtime config is [`src/config/database.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/database.ts); the pool and the Drizzle client are created in [`src/database/db.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/db.ts):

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

**Query timeout.** Every query of the main pool is limited by `DB_QUERY_TIMEOUT_MS` (10 s by default): the server cancels it (`statement_timeout`, SQLSTATE `57014`) and the connection stays usable; if the server does not respond at all, the driver's `query_timeout` fires after 500 ms and `pg-pool` destroys the connection. Without this, a hung query would hold a pool connection forever. The session check and `GET /ready` use their own connections with shorter deadlines ([`session-check-db.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/session-check-db.ts), [`readiness-probe.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/readiness-probe.ts)).

**Connection encryption (`PGSQL_SSL`).** The connection options are shared by the main pool, the session-check pool, the `/ready` connection, `drizzle-kit`, `db:create` and `db:seed` ([`pool-options.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/pool-options.ts)), so the value applies everywhere at once. `false` (the default) — no TLS; `true` — TLS with verification of the server certificate; `require` — TLS without certificate verification (encryption without authenticating the server, like `sslmode=require` in libpq). Any other value is a startup error, not a silent fallback to an unencrypted connection. In a production-like environment with `PGSQL_SSL=false`, a warning is logged at startup (a managed DB without TLS is a risk; for a DB in a trusted private network it is a deliberate choice).

**Time zone.** Date columns are declared as `timestamp` without a time zone, and Drizzle treats them as UTC. So that values set by the DB itself (`defaultNow()`, `now()`) are also in UTC, `connectionOptions` sets `options: '-c TimeZone=UTC -c DateStyle=ISO'` for the main pool, the session-check pool and the `/ready` connection; `db:seed` passes the same time zone. It does not depend on the PostgreSQL server's time zone. `DateStyle=ISO` keeps a timestamp printed as text (`::text`: the audit stamp and the audit cursor) in the form `YYYY-MM-DD HH:MM:SS[.ffffff]` whatever the server's `DateStyle` is.

**SQL logging.** Drizzle prints every query together with its parameters, that is, with the email, identifiers and everything else passed as a parameter. That is why it is disabled in a production-like environment ([`sql-logging.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/sql-logging.ts): `APP_IS_PRODUCTION=true` or `APP_ENV=prod`/`production`) and enabled in the rest.

`drizzle-kit` has its own [`drizzle.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/drizzle.config.ts): it takes the connection from the same `resolveDatabaseConfig()` as the application, `schema: ["./src/database/schema.ts", "./src/database/modules/*.ts"]` (the base tables and the tables of each installed module), `out: "./src/drizzle/migrations"`, the journal table `drizzle.__drizzle_migrations`. drizzle-kit 1.0 has no `strict` option.

## Schema and relations

The base tables are described in [`src/database/schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts) (`pgTable`, `pgEnum`, indexes, `customType`), for example `export const users = pgTable('users', { ... })`. The tables of a [module](/en/backend/modules) live in its own file `src/database/modules/<name>.ts` ([`ai.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/modules/ai.ts): prompts and LLM usage; [`support.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/modules/support.ts): the knowledge base and the chat history), which the module's migration creates; a project without the module has neither the file nor the migration. Only the module itself, and a module that requires it, import that file; [`relations.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts) holds the relations of the base tables only (a module queries its tables with the query builder). The `src/drizzle/` directory contains only migrations; the schema and relations live in `src/database`.

Relations are defined through Relational Queries v2 in [`src/database/relations.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts):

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

The `relations` object is passed to `drizzle({ relations })`, so `db.query.<table>.findMany/findFirst` with `with` are available. However, repositories do not use them at the moment — queries are written with the core query builder, as in [`user-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts):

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

Row types are inferred via `InferSelectModel<typeof users>` / `InferInsertModel<typeof users>`. Services open transactions through `withTransaction` (see [Repositories](/en/backend/repositories#transactions)).

One-time tokens live in tables with the same base (`user_id`, `token_hash`, `expires_at`, `used_at`): `email_verifications`, `email_link_verifications` (`target_email`), `password_reset_tokens` (`target_email` — the address the email was sent to) and, with the `oauth` module, `oauth_link_verifications` (`database/modules/oauth.ts`, the module's migration): a pending link of an OAuth identity to an existing account, with the provider profile (`provider`, `provider_user_id`, `provider_email`, `provider_name`, `provider_avatar`), the account address at the time of sending (`target_email`) and the hash of the browser session id the login started from (`session_binding_hash`). Provider tokens are not stored. See [OAuth](/en/backend/oauth#linking-by-email). Each of these tables and `sms_auth_challenges` has an index `<table>_expires_at_idx`: the [`auth-token-cleanup`](/en/backend/scheduler#jobs) job takes from it a batch of rows expired for longer than `AUTH_TOKEN_RETENTION`, in `expires_at` order, and deletes it by primary key.

The interface preferences of a user live in `user_preferences`, one row per user, kept out of `users` because every session check reads the `users` row. A `NULL` preference means "no choice", and `revision` counts the profile changes; see [Account and profile](/en/backend/account).

## Job queue (`jobs`)

The table of the [job queue](/en/backend/queue) (`jobs` in [`schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts), migration `…_queue_jobs`). Times are `timestamp(6)` without time zone in UTC, like the rest of the schema; the queue's SQL writes them from `(clock_timestamp() AT TIME ZONE 'UTC')`.

| Column           | Type                      | What it holds                                                                                            |
| ---------------- | ------------------------- | -------------------------------------------------------------------------------------------------------- |
| `id`             | `bigserial`               | the job id (`QueueJobRowId`)                                                                             |
| `name`           | `varchar(100)`            | the job type (`email.password-reset`)                                                                    |
| `payload`        | `jsonb`, nullable         | the payload; for `sensitive`, `{ "v": 1, "ct": "<base64>" }`; `NULL` in a `sensitive` job once done/dead |
| `sensitive`      | `boolean`                 | the payload is encrypted and cleared once finished                                                       |
| `payload_key_id` | `varchar(16)`, nullable   | the id of the `QUEUE_PAYLOAD_KEYS` key that sealed the payload                                           |
| `status`         | `varchar(16)`             | `pending`, `running`, `done`, `dead` (CHECK)                                                             |
| `claim_token`    | `uuid`, nullable          | the owner of the current attempt; set only in `running` (CHECK with `locked_until`)                      |
| `attempts`       | `integer`                 | attempts started, `0 ≤ attempts ≤ max_attempts` (CHECK)                                                  |
| `max_attempts`   | `integer`                 | attempts in all, from `defineQueueJob`                                                                   |
| `timeout_ms`     | `integer`                 | the attempt's timeout, from `defineQueueJob`: one claim takes jobs with different timeouts               |
| `run_at`         | `timestamp(6)`            | not before this instant                                                                                  |
| `locked_until`   | `timestamp(6)`, nullable  | the end of the attempt (`timeout_ms` + a margin); past it the reap returns the row                       |
| `last_error`     | `varchar(1000)`, nullable | the code (and for plain types the message through `scrub-error`) of the last failure                     |
| `dedupe_key`     | `varchar(200)`, nullable  | the dedupe key (an HMAC for personal data); `NULL` once done/dead                                        |
| `created_at`     | `timestamp(6)`            | when the job was enqueued                                                                                |
| `finished_at`    | `timestamp(6)`, nullable  | when it became done/dead                                                                                 |

The indexes are partial: `jobs_pending_run_at_idx` (`run_at` of `pending`, the claim), `jobs_running_locked_until_idx` (`locked_until` of `running`, the reap), `jobs_finished_at_idx` (`finished_at` of `done`/`dead`, [`queue-jobs-retention`](/en/backend/scheduler#jobs)) and the unique `jobs_name_dedupe_key_open_idx` (`(name, dedupe_key)` of open jobs with a key).

## pgvector

The [pgvector](https://github.com/pgvector/pgvector) extension (`vector`) is a requirement of the `support` module, not of the base. The module's migration (`20261209155933_support_module`) installs it: its first statements are the module's own SQL, [`app/modules/support/pgvector.sql`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/support/pgvector.sql), then the `support_*` tables. `db:create` and the base migrations create no extension and pass on stock `postgres:16`. While the `support` module is in the project (in the template it is), the PostgreSQL server must have pgvector **even when AI is not configured**: without it `db:migrate` stops at the module's migration. The image of the local PostgreSQL is set by `POSTGRES_IMAGE` ([Configuration](/en/backend/configuration)). The decision and how to move local databases: [ADR 0008](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0008-module-migrations-split.md).

### Why the extension is needed

Support AI answers user questions based on a knowledge base (RAG: first find relevant articles, then pass them to the LLM as context). Searching articles by keywords works poorly: users phrase a question in different words than the article's author. So the search goes by meaning through embeddings, and this needs vector arithmetic in the DB:

1. **Storage.** Each article in `support_knowledge_base` has a column `embedding vector(1536)` ([`modules/support.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/modules/support.ts), `customType` `vector1536`). It holds the vector that OpenAI embeddings (`text-embedding-3-small`, 1536 dimensions) return for the text `title + content`. The vector is written only for the version of the text (`content_version`) it was made from ([AI → Text version](/en/backend/ai)).
2. **Search.** The user's question is translated into English, turned into a vector the same way, and the DB looks for the nearest articles by cosine distance, using the pgvector `<=>` operator ([`searchByEmbedding`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts)):

    ```sql
    SELECT id, title, content, embedding <=> $1::vector AS distance
    FROM support_knowledge_base
    WHERE is_active = true AND embedding IS NOT NULL
    ORDER BY distance ASC
    LIMIT 5;
    ```

3. **Answer.** The found articles are substituted into the system prompt in place of `{context}`, and the LLM answers based only on them.

Without pgvector, you would have to keep the vectors in a separate vector DB (one more service, synchronization with PostgreSQL) or load all the vectors into the application and compute the distance in JavaScript. pgvector gives search in a single SQL query alongside the rest of the article's data, with PostgreSQL transactions and backups. The full scenario is described on the [AI](/en/backend/ai#support-ai-and-the-knowledge-base) page.

### Where it shows up in the code

| Place                                                                                                                                                                                     | What it does                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [`app/modules/support/pgvector.sql`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/support/pgvector.sql)                                          | the DO block that checks pgvector (see below), then `CREATE EXTENSION IF NOT EXISTS vector`                       |
| [`20261209155933_support_module/migration.sql`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261209155933_support_module/migration.sql) | starts with that SQL, then the module's tables, including the column `"embedding" vector(1536)`                   |
| [`support-knowledge-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts)                       | `setEmbedding` (`::vector`, only at the current `content_version`), `clearEmbedding`, `searchByEmbedding` (`<=>`) |

### What happens without the extension

`db:create` and the base migrations pass. `db:migrate` stops at the `support` module's migration before any of its tables is made: the DO block tells three cases apart and raises an error with a hint (`HINT`):

| Case                                                                                                          | What `db:migrate` shows                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. `vector` is not in `pg_available_extensions` (the server has no extension files, e.g. stock `postgres:16`) | `support module: the PostgreSQL server has no pgvector extension …`; the hint: an image with pgvector (`POSTGRES_IMAGE=pgvector/pgvector:1.0.0-pg16-trixie`) or install pgvector on the server |
| 2. The extension is available, not installed in this DB, and the `PGSQL_USER` role may not install it         | `support module: role "…" may not install the vector extension in database "…"`; the hint: ask the DB administrator to run `CREATE EXTENSION vector` in this DB                                |
| 3. `vector` is already installed in the DB, or the role may install it                                        | the migration passes                                                                                                                                                                           |

Case 2 is probed with `CREATE EXTENSION` in a subtransaction, so the server itself decides who may (including managed databases whose admin role is not a superuser). [`pgvector-migration.pg.test.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/support/pgvector-migration.pg.test.ts) covers all three cases.

### How to get PostgreSQL with pgvector

- **Docker (locally):** the `pgvector/pgvector` image, for example `pgvector/pgvector:1.0.0-pg16-trixie`: the value of `POSTGRES_IMAGE` that `pnpm services:up` starts PostgreSQL with (see [Services via Docker Compose](/en/guide/services#services-via-docker-compose)). The regular `postgres` image does not contain the extension. Switching the image on the same volume (`postgres:16` → `pgvector/pgvector:1.0.0-pg16-trixie`) keeps the data: `pgvector/pgvector:1.0.0-pg16-trixie` was checked to open a `postgres:16` volume, and `CREATE EXTENSION vector` passes. Both images must be on the same Debian release: the template's tag is pinned to trixie (`1.0.0-pg16-trixie`), and `postgres:16` is trixie too; an image on bookworm logs `collation version mismatch`, so `docker pull` before the switch.
- **Installed PostgreSQL:** the pgvector package for your PostgreSQL version, for example `brew install pgvector` (Homebrew) or `postgresql-16-pgvector` (apt, the PGDG repository). Other ways are described in the [pgvector README](https://github.com/pgvector/pgvector#installation).
- **Managed services:** most cloud PostgreSQL offerings support pgvector, but the extension has to be allowed or enabled according to the provider's documentation. In a project with `postgres: external`, [`pnpm template:add support`](/en/guide/template-add) checks the same three cases in that database before it writes anything.

pgvector is not a trusted extension, so `CREATE EXTENSION vector` needs a superuser (or the admin role of a managed service). If the `PGSQL_USER` role has no such right (case 2), the DB administrator runs `CREATE EXTENSION vector` in the target DB once by hand; the module's migration then sees the installed extension and passes.

To check that the extension is present:

```sql
SELECT extversion FROM pg_extension WHERE extname = 'vector';
```

### Limitations of the current implementation

- The column dimension is `1536` (`EMBEDDING_COLUMN_DIMENSIONS`); `OPENAI_EMBEDDING_DIMENSIONS` must match it, otherwise startup stops. A different model or dimension requires a column migration and re-indexing of the articles.
- There is no vector index (HNSW / IVFFlat), so the search scans all active articles. For a support knowledge base of hundreds of articles this is enough; for larger volumes, add an index `USING hnsw (embedding vector_cosine_ops)` with a migration.

## Branded ids

Row ids are branded types ([ADR 0007](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0007-branded-types.md), feat-263). Each is declared once in [`database/ids.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/ids.ts), as a value and a type of one name (`export const NoteId = defineRowId('NoteId')` and `export type NoteId = RowIdOf<typeof NoteId>`; the value holds the constructors `NoteId.parse` / `NoteId.of`): (`UserId`, `OAuthAccountId`, `PasskeyId`, `TotpFactorId`, `OneTimeTokenRowId` for the four one-time token tables, `SmsChallengeId`, a nanoid string) and put on the columns with `.$type<…>()`: `users.id` and every column holding a user id (`user_id`, `actor_user_id`, `target_user_id`) are `UserId`. `$type` changes only the TypeScript type: the SQL and the migrations are the same, and `db:generate` sees no change. The schema imports the brands with a relative `import type`, since drizzle-kit loads it without the `#` aliases; its runtime imports are the column defaults that make a brand: `newSessionToken` from `../app/shared/domain/secrets.js` for `users.session_token` (feat-265) and `newSmsChallengeId` from `../app/shared/domain/ids.js` for `sms_auth_challenges.id` (feat-273). Every table carries its brands (feat-264): the id of each row and the foreign keys to it, the secret hashes and the email columns.

## Migrations

Migrations live in [`src/drizzle/migrations`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations) in the Drizzle 1.0 "folder per migration" format: each `<timestamp>_<name>` folder contains `migration.sql` and `snapshot.json`. Since `1.0.0-rc.5`, snapshots are incremental (version `9`): the first migration stores the full schema (`ddl`), the following ones only the difference (`deltas`). drizzle-kit does not accept a snapshot in the older format and asks you to run `drizzle-kit up`; this conversion does not change the migration SQL:

| Migration                                                                                                                                                           | What it does                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`20261017193054_init`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261017193054_init/migration.sql)             | the whole base schema (without the tables of the modules), generated by drizzle-kit from `database/schema.ts`, plus the hand-written trigger `audit_events_no_update`. The 13 base migrations of 2026-10-17…2026-11-22 were squashed into it once ([ADR 0008](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0008-module-migrations-split.md), addendum feat-412); their history is in Git. |
| [`20261215100042_queue_jobs`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261215100042_queue_jobs/migration.sql) | the `jobs` table of the [job queue](/en/backend/queue) with six `CHECK`s (status, attempts, max attempts, timeout, claim, payload key) and four partial indexes ([Job queue](#job-queue-jobs), feat-448). A base migration: it comes after the module migrations because it was made later.                                                                                                                |

The module tables are made by the module migrations, one per module, from the final schema; in the chain they stand by their creation date, so a base migration made later (`…_queue_jobs`) comes after them ([ADR 0008](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0008-module-migrations-split.md), feat-399):

- [`20261209155931_ai_module`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261209155931_ai_module/migration.sql): the `ai` module: enums `llm_prompt_type`, `llm_text_feature`, `llm_text_usage_status`, tables `llm_system_prompts`, `llm_text_usage` with their indexes (including the partial `llm_text_usage_prompt_text_created_at_idx` for `llm-prompt-retention`) and foreign keys (`llm_text_usage.user_id` is `ON DELETE SET NULL`: the usage log outlives a deleted account);
- [`20261209155933_support_module`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261209155933_support_module/migration.sql): the `support` module: its own pgvector SQL ([pgvector](#pgvector)), enum `chat_role`, tables `support_chat_history` (unique index `(user_id, client_message_id)` against a duplicate on resend) and `support_knowledge_base` (`embedding vector(1536)`, `content_version`);
- [`20261210105340_oauth_module`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261210105340_oauth_module/migration.sql): the `oauth` module: tables `oauth_accounts` (`UNIQUE (provider, provider_user_id)`) and `oauth_link_verifications` (one-time tokens linking to an existing account, `UNIQUE token_hash`, indexes `(user_id, provider)` and `expires_at`), both `ON DELETE CASCADE` from `users` (feat-406, ADR 0008 addendum).;
- [`20261210121522_push_module`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations/20261210121522_push_module/migration.sql): the `push` module: enum `push_notification_status`, tables `push_subscriptions` (`UNIQUE endpoint`, `ON DELETE CASCADE` from `users`) and `push_notifications_log` (`user_id` and `subscription_id` `ON DELETE SET NULL`: the log outlives the account and the subscription) with their indexes (feat-407, ADR 0008 addendum).

The base migrations do not touch these tables (checked by `app/modules/support/pgvector-sql.spec.ts`). The roles `support_operator`, `kb_editor`, `user_admin` of the `user_role` enum are the base's (part of the access policy). A local database that applied the chain from before feat-399 (or before feat-406 / feat-407, the `oauth` and `push` tables, or before feat-412, the squash of the base migrations) has to be recreated (drop the database, then `make db-create db-migrate db-seed ARGS=--demo`): its migration journal does not match the new chain.

The table `audit_events` (feat-235) carries a hand-written trigger (at the end of `…_init`), `audit_events_no_update`: the Drizzle snapshot does not know it, so a migration that recreates the table adds it again. See [Audit log](/en/backend/audit-log).

The tables `notifications` and `notification_preferences` (feat-236) hold a user's notification history and channel preferences per category; the `CHECK`s of `kind`, `category` and `channel` are built from the `shared/notifications` catalog, so a new kind needs a new migration. The `push_subscriptions` table (the `push` module) has no `notification_types` column: its module migration makes it without one (the drop that `notification_center` used to carry left it in feat-407). See [Notification center](/en/backend/notifications).

## Scripts

Run in the backend package (`pnpm --filter ./packages/backend <script>`):

| Script           | Command                                    | What it does                                                                                                                                                                                                                                                          |
| ---------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db:create`      | `tsx src/scripts/create-database.ts`       | connects to the `postgres` DB, creates `PGSQL_DB_NAME` if it does not exist; creates no extension (the `support` module's migration installs pgvector) ([code](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/create-database.ts)) |
| `db:create:prod` | `node dist/scripts/create-database.js`     | the same from the built code                                                                                                                                                                                                                                          |
| `db:generate`    | `drizzle-kit generate`                     | generates a new migration folder from the difference between the schema and the snapshot                                                                                                                                                                              |
| `db:check-drift` | `tsx src/scripts/check-migration-drift.ts` | checks that the Drizzle schema matches the migration snapshots; needs no database ([code](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/check-migration-drift.ts))                                                                |
| `db:migrate`     | `drizzle-kit migrate`                      | applies the pending migrations                                                                                                                                                                                                                                        |
| `db:studio`      | `drizzle-kit studio`                       | the Drizzle Studio web interface                                                                                                                                                                                                                                      |
| `db:seed`        | `tsx src/scripts/seed.ts`                  | idempotently inserts the initial prompts, and with `--demo` also demo accounts, see [Seed](#seed) ([code](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/seed.ts))                                                                 |
| `db:seed:prod`   | `node dist/scripts/seed.js`                | the same from the built code                                                                                                                                                                                                                                          |

## Seed

`db:seed` can be run repeatedly: it skips existing rows and overwrites nothing. Everything runs in a single transaction, so on an error nothing is left in the DB and the command exits with code 1. The logic is in [`src/scripts/seed/run-seed.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/seed/run-seed.ts); the reference data of the modules is written by their seeds from the `seed` slot in [`module-seeds.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/seed/module-seeds.ts), first, in the same transaction (the prompts are the seed of the `support` module, [`modules/support/seed.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/support/seed.ts): they are the support chat prompts, kept in the prompt table of `ai`).

| What                                                                                                    | When               | Repeated run                                                                                 |
| ------------------------------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------- |
| The prompts `SUPPORT_SYSTEM`, `SUPPORT_FIRST_CHAT`, `SUPPORT_QUERY_TRANSLATION` in `llm_system_prompts` | always             | `ON CONFLICT (type) DO NOTHING`: prompts edited in the admin panel stay as they are          |
| An admin (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`) and, optionally, a regular user (`SEED_USER_*`)   | only with `--demo` | an existing user (looked up by `LOWER(email)`) is skipped; password and role are not changed |

- The prompt texts come from the same defaults as the services' runtime fallback ([`config/support.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/support.ts)), so the first seed does not change AI behavior. Without rows in the table, AI works on these fallbacks, but the admin panel cannot change the prompt: `UPDATE` does not create a missing row.
- Seed does not depend on `APP_ENV`: without `--demo`, accounts are not created in any environment. With `--demo` in a production-like environment, a warning is printed.
- The email is normalized (`trim().toLowerCase()`), the password is hashed with `hashPassword` from `metautil`, and `email_verified_at` is the current time.
- If `SEED_ADMIN_EMAIL` already belongs to a user with `role = 'user'`, seed finishes successfully with the warning `exists_without_admin_role`: the role is not promoted automatically.
- Idempotency is guaranteed for sequential runs. The user's existence is checked with a `SELECT` before the `INSERT`, so of two simultaneous `--demo` runs one may fail on the unique email index. The transaction is then rolled back, and a repeated run finishes successfully.
- The error is printed without SQL parameters, `detail` and the pg error text, because they may contain an email, a password hash and a `session_token`. Only the error name and the fields `code`, `constraint`, `table`, `column` are printed; the text is kept only for system errors like `ECONNREFUSED` ([`describe-error.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/seed/describe-error.ts)).
- For each record, the report prints `inserted` or `skipped (<reason>)`: `already_exists`, `exists_without_admin_role`, `missing_credentials`, `demo_disabled`.

::: info Prompt cache
The backend reads prompts at startup (`promptService.load()` in the startup of the `ai` module, [`modules/ai/startup.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/ai/startup.ts), from the `startup` slot of [`src/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/index.ts)) and reloads them in the background once the cache is older than `PROMPT_CACHE_TTL_MS` (60 s by default, [`prompt-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/prompts/prompt-service.ts)). Prompts inserted by a seed while the backend runs show up without a restart, within the TTL.
:::

### The first admin in production

The demo scenario is not intended for production. Options:

1. Register the usual way (with a verified email and a second factor when `MFA_REQUIRED_FOR_STAFF=true`) and assign the role via the CLI (writes to the audit log and notifies instances with `user_role_changed`, see [Scripts](/en/reference/scripts#backend)):

    ```bash
    pnpm --filter backend user:set-role --email <admin-email> --role admin
    ```

2. Run `pnpm db:seed:prod --demo` once with `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` set temporarily, and then remove them from the environment right away.

## How to change the schema

```mermaid
flowchart LR
  A[Edit schema.ts] --> B[Update relations.ts]
  B --> C[pnpm db:generate]
  C --> D[Review migration.sql]
  D --> E[pnpm db:migrate]
  E --> F[Repository + tests]
```

1. Change the tables in `src/database/schema.ts`; for new relations, `relations.ts`.
2. `db:generate` will create a new folder in `src/drizzle/migrations`; check the SQL by hand.
3. `db:migrate` will apply it to the local DB.
4. Add methods to the corresponding repository (see [Architecture](/en/backend/architecture) and [Adding a feature](/en/backend/adding-a-feature)).

## Redis

The `ioredis` client is created in [`src/database/redis.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/redis.ts) from the config `#config/redis.js` (`REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_PREFIX`). It is lazy: importing the module opens nothing, and the process that uses Redis opens the connection with `connectMainRedis()` (the server at start, `src/index.ts`, and each CLI that needs Redis); from then on it reconnects in the background. It is used by the session store ([`redis-session-storage.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/redis-session-storage.ts)), WS authentication, password reset and authentication throttling. More details in [Authentication](/en/backend/auth).

The client fails fast instead of hanging: with no offline queue and no retries, and with a command timeout of `REDIS_COMMAND_TIMEOUT_MS` (500 ms); when Redis is unavailable, requests get `503 service_unavailable`. The contract and limitations are in [Redis failure](/en/backend/security#redis-failure).
