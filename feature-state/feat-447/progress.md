# feat-447 — Спільна курсорна пагінація

Spec: `docs/plan/template-simplification-f5-tasks.md`, section "feat-447".

## State

- 2026-12-15: started; `./init.sh` green on `origin/dev` @ 844222d2 (backend 309 files / 4417 tests,
  frontend 149 / 2063, landing 6 / 103).
- 2026-12-15: implementation, tests and docs done; draft PR to `dev`, awaiting code review. The
  "Mark done" archive commit is not made yet.

## What changed

- `shared`: `cursorPageQueryFields`, `CursorQuerySchema` (`1 <= string <= 512`, `CURSOR_MAX_LENGTH`),
  `OffsetPageFields` (was `PaginationFields`); `responses/cursor-page.ts`: `CursorPage<T>`,
  `cursorPageSchema(item, extra?)`. The six list schemas use them.
- `vendor/utils/db/keyset.ts`: `encodeCursor` / `decodeCursor` / `onePart` / `takePage` (pure, no
  `database/` import). `app/shared/db/keyset-sql.ts`: `keysetAfter(columns, values, direction)`.
- Audit, admin users, online history, notifications, support history: `keysetAfter` + `takePage`;
  sessions keep the Redis index and encode through `encodeCursor` (`sessionPositionOf/Parts` parse
  and produce the parts). Every bad cursor → `400 bad_request`, `reason: invalid_cursor`.
- Frontend: `utils/cursor-page.ts` (`isInvalidCursor`); sessions, audit, admin users, online
  history, notifications store, support store adapted; an invalid cursor reads the first page again.
- `gen:resource` and the `backend-feature` skill: the generated list is a cursor page.
- Docs: "Пагінація / Pagination" in `repositories.md`; `audit-log`, `notifications`, `account`,
  `ai` (support history), `gen-resource`, `adding-a-feature`, `controllers`, `guide/your-project` —
  both locales.

## Routes, before → after

| Route                       | Request before → after                                                                                                   | Answer before → after                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `GET /admin/audit-events`   | `cursor` (base64url `occurred_at\|id`, regex), no `limit` → `cursor` (1..512), `limit` 1..200 (50), `'+': 'reject'` kept | `{items, nextCursor}` → same shape, `v1.` cursor                             |
| `GET /admin/users`          | `cursor` = bare user id → opaque `cursor`, `limit` 1..200 (50)                                                           | `{items, total, nextCursor, hasMore}` → `{items, total, nextCursor}`         |
| `GET /admin/history-online` | `cursor` = bare id → opaque `cursor`, `limit` 1..200 (50)                                                                | `{items, total, limit, nextCursor, hasMore}` → `{items, total, nextCursor}`  |
| `GET /notifications`        | `before=<id>`, `limit` 1..50 (20) → `cursor`, `limit` 1..50 (20), `'+': 'reject'` kept                                   | `{items, next, unreadCount}` → `{items, nextCursor, unreadCount}`            |
| `GET /account/sessions`     | `cursor` (base64url `createdAt:publicId`, regex) → `cursor` (1..512), no `limit`                                         | `{current, others, nextCursor}` → `{current, items, nextCursor}`             |
| `GET /support/chat/history` | `before=<id>`, `limit` 1..100 (50), unknown keys ignored → `cursor`, `limit` 1..100 (50), `'+': 'reject'`                | `{status: 'ok', data?, hasMore?}` → `{status: 'success', items, nextCursor}` |

## Decisions

- **The old `?before=` and a cursor over 512 answer `422 validation_failed`, not `400`.** The spec
  says "400 `validation_failed`", but the route validator answers every schema failure with 422
  (`documentation/backend/validation.md`); the tests assert 422 + `validation_failed`.
- **Audit `maxLimit` = `MAX_PAGE_LIMIT` (200).** The spec names only the default (50).
- **`encodeCursor` returns `string`**; callers brand it with `asCursor` (`app/shared/domain/wire.ts`):
  `local/no-brand-cast` allows a cast only in constructor modules, and `vendor/` may not import app.
- **Payload = base64url of a JSON array of strings** (`v1.<base64url(JSON)>`): no separator to escape;
  `decodeCursor` checks the prefix, canonical base64url (round trip), an array of strings, then
  `parse`. `onePart(parse)` is the helper for one-part (id) keys.
- **`cursorPageSchema` uses ArkType's generic pattern** (`type.validate` / `type.instantiate`,
  `type.raw(...) as never`): a plain generic over `Type<Item>` loses the inferred types.
- **Sessions:** `sessionPositionOf` / `sessionPositionParts` stay in
  `vendor/utils/session/session-page-cursor.ts` (they parse and produce key parts, not cursors), so
  there is no own `encode*Cursor` / `decode*Cursor` outside `keyset.ts`.
- **Repositories return `limit + 1` rows; services call `takePage`** (the notifications and support
  repositories no longer cut pages). Their PG tests now page through the services.
- **Notifications store:** the cursor is opaque, so the gap/merge comparisons use the id of the
  oldest item of the page that gave the cursor (`NotificationGap.at`, private `nextAt`).
- **Admin users / online history controllers** no longer parse the cursor as an id; the services
  decode it. The feat-262 "id constructor" rows for `?cursor` and for support/notifications
  `?before` left `entity-id-inputs.spec.ts` / `support-id-inputs.spec.ts`; service specs and HTTP
  tests cover the cursor instead.
- **Incidental fix:** `gen:resource` generated `badRequest('Nothing to update', 'nothing_to_update')`,
  a reason outside the catalog since feat-446, so a generated feature did not compile; the reason is
  dropped (needed to verify the generated cursor list).
- **Audit time zone test** (`audit-events-cursor.pg.test.ts`) builds a fresh pool per zone by mocking
  `#database/pool-options.js` and re-importing `#database/db.js`, and asserts the pool really runs in
  `Pacific/Chatham`.

## Evidence of Completion

- `make check`: clean (EXIT 0) — backend 311 files / 4427 tests, frontend 150 / 2070, shared 177,
  landing 6 / 103, documentation 51, scripts 256.
- `make test-pg` (`PG_TEST_URL` → throwaway `pgvector/pgvector:1.0.0-pg16-trixie` on :5440,
  `REDIS_TEST_URL` → `redis:7-alpine` on :6390): 82 files / 750 tests passed, 0 skipped.
- `make test-redis` (`REDIS_TEST_URL` on :6390): 26 files / 259 tests passed, 0 skipped.
- `pnpm --filter frontend test:e2e`: 278 passed.
- `pnpm docs:build && pnpm docs:verify`: "verify-dist: all checks passed".
- `node --test scripts/gen-resource.test.mjs`: 28 pass; a generated `probe-widgets` feature passed
  backend tsc, eslint, prettier, vitest and its PG test, then was removed with `--remove`.
- Golden path: driven through real servers in the HTTP integration tests (uWebSockets.js + PostgreSQL
    - Redis): paging notifications (unread count on every page), the audit log (54 events of one stamp
      over two pages; microsecond borders in UTC and `Pacific/Chatham`), the support history (120
      messages back in three pages of 40, oldest-first), admin users (`total` on both pages) and the
      online history, sessions (an empty first page with a cursor goes on; `current` only first); and an
      old/foreign cursor → 400 `invalid_cursor`, over-long → 422, on all six routes. The UI side through
      the Playwright mock suite and the component/store specs (invalid cursor → first page again).
      **Not driven by hand** in a browser against a running dev server.

## Notes for Next Session

- Code review pending; fixes go on this branch, then the last commit moves the row to the archive.
