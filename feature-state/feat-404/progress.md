# feat-404 progress

Ф4 follow-ups after feat-398…403 (owner decisions 2026-12-10):

1. /login cold-start budget: raise the limit (GitHub runners measure about 140 070 B gzip against 140 000).
2. Local `packages/backend/.env` got `POSTGRES_IMAGE` by the owner (nothing to do here).
3. Flaky Redis timing tests: ignored by decision.
4. AI disclosure banner and `/ai-policy` stay in a base project; the docs call them a potential capability, with a note.
5. `pgvector/pgvector:pg16` is a moving tag: pin the latest release.
6. Firefox e2e: skipped by decision.

## State

Started.

## Evidence of Completion

Pending.
