# feat-348: patch dompurify in the documentation site (mermaid)

## State

Done, ready for review. Registry PR #1108.

## Change

- `pnpm-lock.yaml`: dompurify 3.4.17 -> 3.5.1 (mermaid@12.2.0 declares `^3.4.12`, so no `pnpm.overrides` entry is needed).
- Only the dompurify entries changed (4 lines). `pnpm update -r --depth Infinity dompurify` also bumped unrelated packages (@opentelemetry/semantic-conventions, @types/node for @types/better-sqlite3), so the lockfile was edited to the dompurify entries alone; `pnpm install --frozen-lockfile` and `pnpm install --lockfile-only` leave it unchanged.

## Evidence of Completion

- Before: `pnpm audit` -> 2 vulnerabilities (1 high GHSA-hrxw-jjj6-2g2j, 1 moderate GHSA-qm7q-q8h9-jg8q), path documentation > mermaid@12.2.0 > dompurify@3.4.17.
- After: `pnpm audit` -> No known vulnerabilities found; `pnpm why dompurify -r` -> 3.5.1 only.
- `pnpm docs:build && pnpm docs:verify` -> exit 0, "verify-dist: all checks passed"; the built assets carry DOMPurify 3.5.1 (mermaid pages: guide/introduction, guide/workflow, guide/http-response).
- `make check` (2026-12-04) exit 0: backend 4140, frontend 1882, shared 168, landing 103, api-playground 129, documentation 26, scripts 140 passed, 0 failed.
- Golden path: no application code changed; the dependency is in the documentation site only.
