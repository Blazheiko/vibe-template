# feat-504: security floors for the December 2026 audit

## Current State

Done, PR open. Baseline `./init.sh` green before the change.

## Plan

- Raise the `minimatch` and `hono` floors, add `parse5`, `es-toolkit`, `postcss-selector-parser` 7.
- `pnpm install`, `pnpm audit`, `make check`, docs build and verify.

## Evidence of Completion

- `pnpm audit`: No known vulnerabilities found (5 before).
- `make check` clean: backend 4729, frontend 2177, landing 103, shared 194, documentation 88, scripts 366.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- By hand: 3 built docs pages opened in headless Chromium, each mermaid diagram rendered, no page errors.
- Not run: PG, Redis and Playwright e2e suites (no application code changed).
