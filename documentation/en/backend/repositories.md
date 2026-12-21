---
sidebar:
    group: backend
    order: 80
---

# Repositories

A repository is the **data access layer**: the only place where (by design) SQL is written through Drizzle. Each repository is responsible for one table or a closely related group of tables and gives services a set of named operations — `findById`, `findByEmail`, `create`, `markUsed` — instead of raw queries.

## Why this layer is needed

- **SQL in one place.** A service speaks the language of the domain ("find the user by email"), not the language of queries. When the schema, an index or the way of searching changes (for example, `LOWER(email)`), one repository method is fixed, not all the services.
- **Types from the schema.** Row types (`UserRow`, `UserInsert`) are derived from Drizzle tables via `InferSelectModel` / `InferInsertModel`, so changing a column immediately highlights all the places it is used.
- **Testable services.** Services import a repository from the module that owns it (`#app/shared/user/user-repository.js`, `./support-repository.js`), so in tests that module is easy to replace with `vi.mock` and check business logic without PostgreSQL.
- **Clear responsibility.** A repository does not make business decisions, does not log and does not wrap errors in `Result` — it only reads and writes data. The decision "what to do if the record does not exist" is made by the service.
- **Query optimization in one place.** Pagination, aggregates in SQL, batch loading of related data without N+1, pgvector search — all of these are implementation details hidden behind a simple method.

For the DB schema and migrations see [Database](/en/backend/database).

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

## Structure

A repository lives with its owner: the shared ones in the domains of [`app/shared/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared) (`user/`, `auth/`, `audit/`, `communication/`), a module's in its folder (`app/modules/ai/usage/`). A feature's repository lives in its folder `app/features/<name>/` (for example [`support-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-repository.ts)), and only that feature's services import it. Each module exports an **object literal** (not a class) with async methods, often typed with an interface, for example `export const userRepository: IUserRepository = { ... }` in [user-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts).

There is no shared barrel: a repository and its types (`UserRow`, `AuditEventRow`, …) are imported from its file. The layer is the `-repository.ts` suffix; which layers may import it is checked by [`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts).

## DB access

Each repository imports the single Drizzle instance and the tables from the schema:

<!-- snippet: packages/backend/src/app/shared/user/user-repository.ts -->

```ts
import { db } from '#database/db.js'
import { users } from '#database/schema.js'
import type { InferInsertModel, InferSelectModel, SQL } from 'drizzle-orm'
export type UserRow = InferSelectModel<typeof users>
export type UserInsert = InferInsertModel<typeof users>
```

Row types are derived from tables via `InferSelectModel` / `InferInsertModel`, and update types via `Partial<Pick<...>>` ([user-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts)).

### Transactions

Several writes that must happen together or not at all are run by a service through `withTransaction` ([transaction.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/transaction.ts)): it opens a Drizzle transaction, commits when the callback returns, and rolls back when it throws. Repository methods that can take part in such a transaction accept an optional last argument `executor` (`DbExecutor`: `db` or `tx`); without it they work on `db`. Most repositories' write methods work this way: `userRepository.update` / `updateIfSessionToken`, `userPreferencesRepository.applyPatch`, in the token repositories `create`, `invalidatePendingByUserId` and `markUsed`, as well as the audit log, the MFA factors and the job queue; a search for `DbExecutor` in the `*-repository.ts` files gives the full list. `userRepository.lockById(id, tx)` reads the user row with `FOR UPDATE`: all flows that consume or issue a one-time token take this lock first and therefore run one after another for a single user.

`withTransaction`, the `DbExecutor` / `DbTransaction` types, `isUniqueViolation` / `isServerRejection` ([db-errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/db-errors.ts)) and `readClockTimestamp` ([db-clock.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/db-clock.ts), the database clock the audit log stamps its events with) are not repositories: they live next to the client in `src/database/` and are imported by their own path (`#database/transaction.js`, `#database/db-errors.js`, `#database/db-clock.js`), never through the barrel. They hand out neither the client nor the tables, so a service that opens a transaction still does not touch `db`.

```ts
// lock → check → consume → action → invalidate the rest (one-time-token.ts)
const outcome = await runTokenTransaction(passwordResetRepository, token, {
    apply: (user, tx) => userRepository.update(user.id, { password, sessionToken }, tx),
    invalidate: [passwordResetRepository],
})
// outcome.kind: 'applied' | 'unusable' (used / expired) | 'rejected' (check refused) | 'user_missing'
// a transaction failure is thrown; a unique index violation is read by isUniqueViolation (database/db-errors.ts)
```

## Typical methods and return values

- **`create`** — `db.insert(...).values(...).returning()`; if no row came back, an `Error` is thrown (`"Failed to create user"`). The `createdAt`/`updatedAt` fields are set by the repository itself.
- **`findBy*`** — `select().from().where().limit(1).then((rows) => rows.at(0))`; a missing record is `undefined`, not `null` and not an exception.
- **`update` / `delete`** — return the updated row (`UserRow | undefined`) or a `boolean`.
- Repositories return **raw Drizzle rows** (`bigint` id, `Date`) or narrow projections (`AdminUserListRow` with `select({ id, name, ... })`). They do not return `Result`, and throw on a DB failure. A unique index violation that means a business outcome is recognized by the service via [`isUniqueViolation`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/db-errors.ts): Drizzle wraps the pg error in `DrizzleQueryError`, and the code `23505` is in `cause`. A service calls repositories without a wrapper ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)), for example `await userRepository.findById(...)` in [main-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/main-service.ts).

- Ids in the signatures are branded (`UserId`, `PasskeyId`, …; [ADR 0007](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0007-branded-types.md)), and the owner comes first: `rename(userId, id, name)`, `deleteForUser(userId, id, tx)`. Swapped ids of two tables do not compile; two ids of one brand (an admin and a target user) go in an object parameter.

## Query patterns

| Pattern                                                                                   | Example                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dynamic `WHERE` from an `SQL[]` array + `and(...)`                                        | `listAdminUsers` in [user-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts), `buildHistoryWhereClause` in [user-online-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/communication/user-online-repository.ts)                                                                                                                                                                    |
| `limit`/`offset` pagination                                                               | `findText` in [llm-usage-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/ai/usage/llm-usage-repository.ts), `findAll` in [support-knowledge-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts)                                                                                                                                                                   |
| Keyset page: `limit + 1` rows after `keysetAfter`, a parallel `count()` via `Promise.all` | `listAdminUsers` (`Promise.all` in the repository itself); the repository gives `listHistory` and `countHistory` separately, and [`admin-online-history-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/admin/admin-online-history-service.ts) runs them in parallel (see [Pagination](#pagination))                                                                                                                                                          |
| `sql` fragments                                                                           | case-insensitive search `LOWER(email)`, atomic increment `attemptCount + 1` (`consumeAttempt`) in [sms-auth-challenge-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/sms-auth-challenge-repository.ts), `count(*)` in `getTextStats`                                                                                                                                                                                                                    |
| pgvector                                                                                  | `setEmbedding` and `clearEmbedding` — a plain `update().set()` (the vector as a `[…]` literal with the condition `content_version = version`, `NULL` together with `updatedAt` in one query); `searchByEmbedding` — `db.execute` with the `<=>` operator and `::vector`, columns and table are substituted from schema objects, not strings; in [support-knowledge-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts) |

There is one join: `userPreferencesRepository.findProfileByUserId` reads the name from `users` and the preferences through `leftJoin(userPreferences, …)` ([user-preferences-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-preferences-repository.ts)). Two methods that replace a file run their own transaction: `userRepository.replaceAvatarIfSessionToken` and `supportKnowledgeRepository.replaceScreenshot` lock the row `FOR UPDATE` and return the key they replaced. Upserts (`onConflictDoUpdate` / `onConflictDoNothing`): `userPreferencesRepository.applyPatch` (creates the preferences row or updates it and increments `revision`), `notificationPreferenceRepository` ([notification-preference-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/notification-preference-repository.ts)), enqueuing a job with a deduplication key (`dedupeKey`) ([queue-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/queue/queue-repository.ts)) and, in the `support` module, `supportRepository.addUserMessageOnce` (on `(user_id, client_message_id)`). Related data is loaded with a separate query for the whole result set, not per row; an example from the `push` module: `findByUserIdWithLogs` in [push-subscription-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-repository.ts) fetches the subscriptions, and then in one query the 5 most recent logs of each via `row_number() over (partition by subscription_id order by sent_at desc, id desc)` ([push-notification-log-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-notification-log-repository.ts)). Aggregates are computed in SQL (`count(case …)`), not in JS.

A pgvector search fragment (the `support` module, `searchByEmbedding`):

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

The result of `db.execute` is mapped to camelCase by hand and normalizes `id`/`distance`, which may arrive as strings. The pgvector extension is required, see [Database → pgvector](/en/backend/database#pgvector).

## Pagination {#pagination}

A list that grows while it is read, or is long, pages by a **cursor** (keyset): the next page starts after the last row of the previous one, so a row added or removed meanwhile neither shifts nor repeats a page. Six lists work this way: the audit log, the admin user list, the connection history, the notifications, the sessions of the account and the support chat history; the [resource generator](/en/backend/gen-resource) writes its list the same way. Offset pages (`page`, `limit`: `OffsetPageFields` in [common.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/query/common.ts)) are left for small lists read by page number (the AI usage log, the knowledge base).

**Request.** `cursorPageQueryFields({ defaultLimit, maxLimit })` gives `cursor?` (1–512 characters, no other check in the schema) and `limit`. The schema checks only the length on purpose: the alphabet, the version and the content of a cursor are checked when the backend decodes it, so garbage or an old cursor answers `400` with a reason, not `422 validation_failed` without one. A cursor longer than 512 is `422 validation_failed`.

| List                 | Route                       | `limit`           | Extension of the answer |
| -------------------- | --------------------------- | ----------------- | ----------------------- |
| Audit log            | `GET /admin/audit-events`   | 1–200, default 50 | —                       |
| Users (admin)        | `GET /admin/users`          | 1–200, default 50 | `total`                 |
| Connection history   | `GET /admin/history-online` | 1–200, default 50 | `total`                 |
| Notifications        | `GET /notifications`        | 1–50, default 20  | `unreadCount`           |
| Sessions             | `GET /account/sessions`     | none (50 a page)  | `current`               |
| Support chat history | `GET /support/chat/history` | 1–100, default 50 | —                       |

The sessions take no `limit`: a page is bounded by its size and by how many members of the Redis index one request may look at (see [Account → Active sessions](/en/backend/account)).

**Answer.** The shared core `{ status: 'success', items, nextCursor }` (`CursorPage<T>` and `cursorPageSchema(item, extra?)` in [cursor-page.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/cursor-page.ts)) plus the fields of the list (the table above). `nextCursor: null` means the list is exhausted. Any other value means ask again with it, **even when the page is shorter than `limit` or empty** (the session index may hold expired members); a client stops on `null` only. `total` is the count of every match of the filters and is the same on every page.

**Cursor.** Opaque text `v1.<payload>`: the payload is base64url of a JSON array of the tag of the list (`notifications`, `admin-users`, …) and the key parts of the last row of the page, as text, so nothing loses precision (a `bigint` id, a PostgreSQL `timestamp` with microseconds). [`vendor/utils/db/keyset.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/db/keyset.ts) holds the pure functions: `encodeCursor(format, parts)`, `decodeCursor(text, format, parse)` with a format `<list>.<version>` (`notifications.v1`) of its own for every list (null on any deviation: no prefix, another version, a payload that is not canonical base64url of an array of strings, the tag of another list, parts `parse` refuses) and `takePage(rows, limit, keyOf)` over `limit + 1` rows read in the order of the key. The SQL condition `(a, b) < (x, y)` is built by `keysetAfter(columns, values)` in [`app/shared/db/keyset-sql.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/db/keyset-sql.ts): one direction for every column, each value cast to the type of its column (`${id}::bigint`, `${text}::timestamp`). The id is the last key part, so rows with an equal first key (the same `occurred_at`) are still ordered and none is lost or repeated at a page border. No list writes its own cursor codec.

**A key of several parts** (a timestamp and an id, as in the audit log). The reference is `AUDIT_CURSOR_FORMAT` (`audit-events.v1`) in [`audit-events-query-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/admin/audit-events-query-service.ts) and the query in [`audit-events-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/audit/audit-events-repository.ts):

- the repository selects the timestamp as text, `` occurredAt: sql<string>`${t.occurredAt}::text` ``, not as a `Date`: the cursor then carries the microseconds of PostgreSQL, which a `Date` lacks. The form `YYYY-MM-DD HH:MM:SS[.ffffff]` relies on the connection's `DateStyle=ISO` ([Database → Connection](/en/backend/database#connection), "Time zone");
- `onePart(<Name>Id.parse)` parses only a cursor of one id, so the list writes its own `parse(parts)` for `decodeCursor`: exactly two parts, the timestamp by a regular expression and as a real date, the id through `<Name>Id.parse`, otherwise `null` (`auditPositionOf`): garbage becomes `400 invalid_cursor`, not a `500` from the database;
- the condition is ``keysetAfter([t.occurredAt, t.id], [sql`${cursor.occurredAt}::timestamp`, sql`${cursor.id}::bigint`])``, and `encodeCursor(format, [occurredAt, String(id)])` writes the parts in the same order.

**Invalid or old cursor** (no prefix, another version, garbage, a cursor of another list) → `decodeCursor` gives null → **`400 bad_request` with reason `invalid_cursor`**. The frontend reads the first page again on this reason ([`cursor-page.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/cursor-page.ts)).

## Redis

There are no Redis repositories: every `*-repository.ts` module works only with PostgreSQL. Redis is used directly from services and the WS layer — [auth-throttle-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/auth-throttle-service.ts) (Lua `INCR`+`PEXPIRE`, key `auth:throttle:*`), [generate-ws-token-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/generate-ws-token-service.ts) (`SET … EX`), [ws-session-auth.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-session-auth.ts) (`auth:ws:*`).

An expiry is set only through the helpers of [redis-ttl.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/redis/redis-ttl.ts): `setWithTtlSeconds` (`EX`) takes `Seconds`, `setIfAbsentWithTtlMs` (`PX … NX`) takes `Milliseconds`, and `secondsArg` / `msArg` pass a TTL to a Lua script. ioredis types an expiry as a bare number, so without them a duration in the wrong unit would compile; ESLint refuses `setex`, `pexpire`, `expire`, `getex` and `set(…, 'EX' | 'PX', …)` in the whole backend, the session layer of `vendor/` included.

## Repositories by domain

The methods of each repository are in its file (the interface at the top of the file) and in the IDE; this is where each one lives.

| Domain                                                              | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The user and their preferences                                      | [`user-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts), [`user-preferences-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-preferences-repository.ts)                                                                                                                                                                                                                                                                                                                                                                       |
| One-time tokens (password reset, email confirmation and email link) | [`token-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/token-repository.ts) (`createTokenRepository`), [`password-reset-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/password-reset-repository.ts), [`email-verification-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/email-verification-repository.ts), [`email-link-verification-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/email-link-verification-repository.ts) |
| SMS sign-in                                                         | [`sms-auth-challenge-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/sms-auth-challenge-repository.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Second factor                                                       | [`totp-factor-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/totp-factor-repository.ts), [`webauthn-credential-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/webauthn-credential-repository.ts), [`recovery-code-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/recovery-code-repository.ts)                                                                                                                                                                                           |
| Purging expired rows                                                | [`expired-rows-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/expired-rows-repository.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Audit log                                                           | [`audit-events-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/audit/audit-events-repository.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Connection history                                                  | [`user-online-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/communication/user-online-repository.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Job queue                                                           | [`queue-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/queue/queue-repository.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Notifications                                                       | [`notification-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/notification-repository.ts), [`notification-preference-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/notification-preference-repository.ts)                                                                                                                                                                                                                                                                                                                   |
| Readiness check                                                     | [`health-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/health-repository.ts) (`SELECT 1`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

::: info Module
Module repositories exist only in a project with that module: `oauth`: [`oauth-account-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-account-repository.ts), [`oauth-link-verification-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-link-verification-repository.ts); `push`: [`push-subscription-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-repository.ts), [`push-notification-log-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-notification-log-repository.ts); `ai`: [`llm-usage-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/ai/usage/llm-usage-repository.ts), [`prompt-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/prompts/prompt-repository.ts); `support`: [`support-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-repository.ts), [`support-knowledge-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-knowledge-repository.ts).
:::

## Rules

- Repositories contain only data access: building queries, setting `createdAt`/`updatedAt`. Business decisions (session checks, error codes) belong in services.
- A one-time token (password reset, email confirmation, email linking) is consumed atomically: `markUsed` is `UPDATE … SET used_at = clock_timestamp() WHERE id = ? AND used_at IS NULL AND expires_at > clock_timestamp() RETURNING *`, so of two parallel requests with the same token only one gets the row (the other gets `undefined`). `clock_timestamp()`, not `now()`: `now()` is fixed at the start of the transaction, and a token that expired while the transaction waited for the lock would pass the check. An expired token found before the transaction is marked used by `burn`.
- The token transaction is driven by a single helper, `runTokenTransaction` in [`one-time-token.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/one-time-token.ts): user lock → `check` of the row (a refusal consumes the token and changes nothing else) → consume → `apply` (password change, confirmation, new email) → invalidate the user's remaining pending tokens in the given tables by `user_id`, **without** an exception by `id` (ids of different tables are unrelated, and the consumed token is no longer pending). A failure after the write rolls everything back, and the link stays usable. Issuing is `issueTokenLocked`: under the same lock, a row check, invalidation of previous tokens and insertion of a new one in a single transaction, so two parallel requests leave exactly one valid token. The `afterIssue` hook enqueues the mail's [job](/en/backend/queue) in the same transaction (passed by [`issueTokenWithEmail`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/queued-email-service.ts)), so a failed enqueue rolls back both the new token and the invalidation of the previous ones: the previous link stays valid. The worker sends the mail itself after the commit.
- The four token repositories are one and the same [`createTokenRepository`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/token-repository.ts) over four tables (they were not merged: a migration with no gain); `oauthLinkVerificationRepository` adds `invalidatePendingByUserIdAndProvider` to it.
- Repositories do not log: `completeBySocketUuid` returns `false`, and the "no record found on disconnect" warning is written by `userOnlineService`.
- Repositories are called only from services; controllers, middleware and the WS coordinator go through services.

## Testing

Repositories are covered by `*.pg.test.ts` integration tests against a real PostgreSQL next to the code (for example [`support-repository.pg.test.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-repository.pg.test.ts), `oauth-account-repository.pg.test.ts`, `support-knowledge.pg.test.ts`, `llm-usage.pg.test.ts`, `push-data.pg.test.ts`; run with `pnpm --filter backend test:pg`, see [Testing](/en/backend/testing)) and by the [`push-subscription-repository.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-repository.spec.ts) unit test, which mocks `#database/db.js`. In service tests a repository is mocked via `vi.mock` of its own module, for example `#app/shared/user/user-repository.js` (a service that opens a transaction also mocks `#database/transaction.js`, for example `withTransaction: (work) => work({})`, as in [one-time-token.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/one-time-token.spec.ts)), and a feature service in `app/features/<name>/` mocks its own repository module, as in [push-subscription-service.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts):

<!-- snippet: packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts -->

```ts
vi.mock('./push-subscription-repository.js', () => ({
    pushSubscriptionRepository: pushSubscriptionRepositoryMock,
}))
```

Repositories are mocked the same way in `auth-service.spec.ts`, `main-service.spec.ts` (the repository module), `support-service.spec.ts`, `knowledge-base-service.spec.ts` (the feature module) and others. Since services that access `db` directly bypass this mock, for them you will have to mock `#database/db.js`.

## Related layers

- [Controllers](/en/backend/controllers) — HTTP/WS adapters: accept a request and return a response.
- [Services](/en/backend/services) — business logic, return `AppResult<T>`.
- [Repositories](/en/backend/repositories) — the only place where SQL is written.
- [Transformers](/en/backend/transformers) — converting DB rows into public DTOs.

For the overall picture see [Architecture](/en/backend/architecture), for a step-by-step example see [Adding a feature](/en/backend/adding-a-feature).
