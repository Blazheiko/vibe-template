# feat-394 — User serialization through transformers with an allow-list; one user wire shape (`createdAt`)

Status: review. Branch `refactor/feat-394-user-transformers`, from `origin/dev` at 1d928fe2.

## Finding

- `mainService.init` builds the `user` DTO inline (hand-written `InitUserPayload`), against the
  rule of step 5 of `adding-a-feature.md`: the transformer turns a row into a DTO with an
  explicit allow-list, the service only calls it.
- `userTransformer.serialize` is a deny-list (`...rest` after dropping `password`,
  `sessionToken`, `webauthnUserHandle`): a new `users` column reaches every sign-in answer.
  It emits `created_at`/`updated_at`, while init emits `createdAt`/`updatedAt`.

## Plan

1. Part 1: `features/main/init-user-transformer.ts` (`serialize(user, profile)`), return type
   derived from `InitResponseSchema`; `InitUserPayload` removed; spec (unknown column,
   emailVerified, dates, nulls).
2. Part 2: `userTransformer` lists every field, emits `createdAt`/`updatedAt`; one shared schema
   for the fields common to the auth and the init user; `AuthUserSchema`, auth-service,
   auth-success, frontend, fixtures; spec (unknown column, secrets).
3. Docs (uk + en): transformers, getting-started, architecture, how-backend-works, glossary,
   backend README.

## Evidence of Completion

Baseline: `./init.sh` on `origin/dev` 1d928fe2 exit 0 (backend 4249, frontend 2020,
api-playground 129, landing 103).

- `make check` exit 0: backend 4255 passed (+6: the two transformer specs), frontend 2020,
  api-playground 129, landing 103, shared 171, scripts 187, documentation 34.
- `make test-pg` (`PG_TEST_URL` pgvector/pgvector:pg16 on 5452 and `REDIS_TEST_URL`
  redis:7-alpine on 6402, throwaway containers, removed): 73 files, 734 passed, 0 skipped. The
  HTTP suites sign in and call main/init through real routes with response validation, so the
  new `AuthUserSchema` / init user shape is checked against real answers.
- `make test-redis` (same Redis): 22 files, 257 passed, 0 skipped.
- `pnpm --filter frontend test:e2e`: 370 passed (chromium, webkit, Mobile Safari, mock,
  mock-webkit, sentry, incl. login, register, auth, dashboard specs); 82 failed, all of them
  the firefox / mock-firefox projects failing at `browserType.launch` ("Could not find profile
  folder", the Playwright Firefox build of this machine; same with TMPDIR moved and outside the
  sandbox): no Firefox test ran.
- `pnpm docs:build && pnpm docs:verify`: passed.

Golden path: covered by the PG HTTP suites (sign-in, then main/init on a real server stack with
strict response validation); no manual browser session.

## Shared schema

`shared/src/responses/user.ts` `UserBaseSchema` holds the fields common to the auth user and the
init user (id, name, phone, emailVerified, emailVerifiedAt, avatar, role, createdAt, updatedAt).
`AuthUserSchema` adds `email?: string | null`; the init user adds `email: string` (`''` for a
phone-only account, kept as before) and the profile. The backend transformers return
`Required<>` of those types, so every declared field must be listed.
