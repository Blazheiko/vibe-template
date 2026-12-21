# feat-503 — Docs hand-copied snippets checked against the code

## State

Branch from origin/dev at 7c5475d1. Plan: docs/plan/documentation-snippets-plan.md, step 2.

## Plan

1. `<!-- snippet: <path> -->` marker: the block's non-empty lines, indentation ignored, in order, in that file; elision lines skipped.
2. Inventory the hand-copied blocks of both locales; split the support chat example; mark or include the others.
3. Tests; workflow page (both locales) and the docs-page skill describe the marker.

## Evidence of Completion

- `make check`: clean. backend 4729/4729 (341 files), frontend 2177/2177 (161 files), landing 103/103, shared 194/194, documentation 88/88 (was 78), root scripts 366/366.
- `pnpm docs:build && pnpm docs:verify`: `verify-content: all checks passed`, `verify-dist: all checks passed`; no `snippet:` text in the built HTML.
- 34 snippet markers per locale. Blocks rewritten from the source where they had drifted: the admin WS handler, the support chat check, `findById`, the repository imports, the pgvector query, the support WS group, the push and avatar service tests, the user transformer, the WS message schema, the login schema, the auth routes imports; page comments moved to the prose; the support chat example in `index.md` split into a WS and an HTTP block.
- Left unmarked on purpose (not copies of one file): `gen:resource` output in `backend/adding-a-feature` and `backend/validation`, the Discord provider tutorial in `backend/oauth`, the `note_created` event example in `backend/websocket`, `guide/first-endpoint`, the `api-key-guard.ts` sketch, the `/doc/routes` output sample.
- By hand: changing `getChatHistory(userId, { cursor, limit })` in `support-controller.ts` → `index.md:223` and `en/index.md:223` report the line as not in the file; file restored.
- Prettier writes a blank line between an HTML comment and a fence, so a marker allows blank lines before its block.
