# feat-404 progress

Ф4 follow-ups after feat-398…403 (owner decisions 2026-12-10):

1. /login cold-start budget: raise the limit (GitHub runners measure about 140 070 B gzip against 140 000).
2. Local `packages/backend/.env` got `POSTGRES_IMAGE` by the owner (nothing to do here).
3. Flaky Redis timing tests: ignored by decision.
4. AI disclosure banner and `/ai-policy` stay in a base project; the docs call them a potential capability, with a note.
5. `pgvector/pgvector:pg16` is a moving tag: pin the latest release.
6. Firefox e2e: skipped by decision.

## State

Done: budget 144 000 B, profiles nightly blocks on it again; POSTGRES_IMAGE pinned to
pgvector/pgvector:1.0.0-pg16-trixie (latest pgvector release on Docker Hub, 2026-12-08) with a test
keeping .env.example and POSTGRES_IMAGES in step; AI note in guide/new-project (uk + en), support
manifest and inventory. The applied support migration and pgvector.sql keep their hint text
(`pgvector/pgvector:pg16`): applied migrations are not edited.

## Evidence of Completion

- `./init.sh` baseline: exit 0 (/login 136.7 KB of 136.7 KB).
- `make check`: exit 0. backend 4275, frontend 2041, api-playground 129, landing 103, scripts 231;
  verify-modules 2 manifests; no drift; /login 136.7 KB (uk) of 140.6 KB.
- `make test-pg` (own pgvector/pgvector:1.0.0-pg16-trixie, postgres:16 as PG_NO_VECTOR_TEST_URL,
  redis:7-alpine): 76 files / 737 tests, 0 skipped. `make test-redis`: 22 / 257, 0 skipped.
- By hand: a postgres:16 volume opened by the pinned image, data kept, `CREATE EXTENSION vector`
  1.0.0, cosine distance works; no collation warning (both trixie). Containers and volume removed.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Workflows run by hand on the branch, all green:
  - profiles.yml (base, full, base + template:add; cold-start now blocking: 134.4 / 136.8 / 136.8 KB
    of 140.6 KB): https://github.com/Blazheiko/vibe-template/actions/runs/48509611591
  - ci.yml (quality /login 136.8 KB, e2e, e2e-live): https://github.com/Blazheiko/vibe-template/actions/runs/48509616554
  - pg-tests.yml: https://github.com/Blazheiko/vibe-template/actions/runs/48509621770
