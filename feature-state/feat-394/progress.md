# feat-394 — User serialization through transformers with an allow-list; one user wire shape (`createdAt`)

Status: in_progress. Branch `refactor/feat-394-user-transformers`, from `origin/dev` at 1d928fe2.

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

(filled in below as the checks run)
