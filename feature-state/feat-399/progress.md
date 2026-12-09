# feat-399: pgvector out of the base, ai/support migrations split

## State

In progress.

## Scope

The "feat-399" section of `docs/plan/template-simplification-f4-tasks.md`: an ADR for the one-off
rewrite of applied migrations; the DDL of the `ai` and `support` tables moves out of the base
migrations into one migration per module at the end of the chain; `support`'s own SQL (DO block
with the three-case pgvector matrix, then `CREATE EXTENSION`); `db:create` and `pg-global-setup`
no longer create `vector`; `POSTGRES_IMAGE` in compose, prod compose, CI and `.env.example`;
documentation in both locales.

## Evidence of Completion

Pending.

## Notes for Next Session

None.
