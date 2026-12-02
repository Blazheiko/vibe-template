# feat-318 — TS hardening: review fixes

Fixes from the code review of feat-313…316 (`/code-review medium 7c56380e..feat-316`).

## State

Done, ready for review.

## Changes

1. **(important)** An unreadable session record is deleted once read again. Before feat-315 a
   record with an unparseable `createdAt` was deleted by the age check; the decoder returned
   null before it. Now `getSession` deletes a record it cannot decode (a failed delete is
   logged, the answer stays null) and the WebSocket upgrade deletes it too.
2. **(pre-existing)** The active-sessions list reads records through `decodeSessionRecord`, so
   a record the storage treats as gone is not shown as a device: it is a dead member, dropped
   with its record and index entry (this also cleans the member a `getSession` deletion leaves).
3. **(nit)** A compare-and-set that wrote a record the decoder refuses throws
   (`Session update wrote a record of another shape`): a bug of the caller, not a gone session.
4. **(nit)** `no-brand-cast`: `seen` keyed by the remaining depth, so a type first met near the
   depth limit is walked again when it comes near the top.
5. **(nit)** The WebSocket upgrade no longer logs a second warning for an unreadable record (the
   decoder logs it once).
6. **(nit, no change)** The adding-a-feature tutorial and the backend-feature skill describe the
   happy-path `defineRoute` / `contractSchemas` pattern, which feat-314 did not change; the new
   refusals are documented in `routing.md`.

Docs: `documentation/backend/auth.md` (uk, en).

## Evidence of Completion

- Red first: storage (12 broken-record cases did not delete, the bad-write case did not
  throw), WS (4 cases did not delete), Redis list test, rule test (1 failed).
- `make check` green (backend 4078, frontend 1859, landing 103, api-playground 115; rule and
  scripts tests 45).
- Redis suite on a local `redis:7-alpine` (port 6390): 22 files, 237 passed, 0 skipped.
- After merging main (feat-316/317 in): `make check` green (backend 4078, frontend 1862,
  landing 103, api-playground 115); `pnpm docs:build && pnpm docs:verify` passed.
