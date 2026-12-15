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
- **Payload = base64url of a JSON array of strings, the list tag first** (`v1.<base64url(JSON)>`): no separator to escape;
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

## Review fixes (independent review of #1283, no blockers)

1. **Cursors were interchangeable between the four id-keyed lists** (all `v1` + one id). The cursor
   format is now `<list>.<version>` (`audit-events.v1`, `admin-users.v1`, `online-history.v1`,
   `notifications.v1`, `sessions.v1`, `support-history.v1`; generated lists `'<name>.v1'`); the
   list tag leads the JSON payload and `decodeCursor` refuses another tag → `400 invalid_cursor`.
   The wire form stays `v1.<payload>`. Tests: keyset spec (cursor of list A on list B → null),
   HTTP: admin-users cursor on `/admin/history-online` → 400, support-history cursor on
   `/notifications` → 400; service specs (notifications cursor on support, history cursor on users).
2. **Online history**: HTTP cases for ids `9223372036854775808`, `0`, `007` inside the cursor → 400,
   and `9223372036854775807` → 200.
3. **`stores/support.ts` `loadEarlier`** checks that its cursor is still current before acting on the
   answer, so an `invalid_cursor` answered after a clear reads nothing again (spec added).
4. **DateStyle**: instead of `to_char` (which would change the `occurredAt` text the API answers and
   the audit stamp), every app connection pins `DateStyle=ISO` next to `TimeZone=UTC`
   (`database/pool-options.ts`), so `::text` is `YYYY-MM-DD HH:MM:SS[.ffffff]` whatever the server
   setting; `pool-options.spec.ts` and `session-check-pool.pg.test.ts` check it; `database.md` both
   locales.
5. **Lint warnings** in `e2e/mock/notifications.spec.ts` (waitForTimeout) and
   `e2e/mock/page-scroll.spec.ts` (2 × conditional in test) exist on `origin/dev` too (linted the
   `origin/dev` blobs): not introduced here, left as they are.

## Evidence of Completion

- After the review fixes: `make check` clean — backend 311 files / 4431 tests, frontend 150 / 2071,
  shared 177, landing 6 / 103, documentation 51, scripts 256; `make test-pg` 82 files / 750 tests,
  0 skipped; `make test-redis` 26 / 259, 0 skipped; `pnpm --filter frontend test:e2e` 278 passed;
  docs build + verify passed; generator tests 28 and a generated probe feature (tsc, eslint,
  vitest 11, PG 2).
- Before the review: `make check`: clean (EXIT 0) — backend 311 files / 4427 tests, frontend 150 /
  2070, shared 177, landing 6 / 103, documentation 51, scripts 256.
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
