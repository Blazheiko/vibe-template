# feat-502 — Docs content check reads paths inside code blocks

## State

Branch from origin/dev at 4574a832. Plan: docs/plan/documentation-snippets-plan.md, step 1.

## Plan

1. `fencedBlocksOf(text)` in `scripts/verify-skills.mjs`; `codeSpansOf` and `commandTextsOf` on top of it.
2. `content.mjs`: paths in code blocks (imports, a heading path comment, shell lines), workspace-package subpaths through `exports`.
3. Tests; fix the mismatches found in both locales.

## Evidence of Completion

- `make check`: clean. backend 4729/4729 (341 files), frontend 2177/2177 (161 files), landing 103/103, shared 194/194, documentation 78/78 (was 70), root scripts 366/366 (was 362).
- `pnpm docs:build && pnpm docs:verify`: `verify-content: all checks passed`, `verify-dist: all checks passed`.
- Coverage on this repository: 214 import specifiers (30 workspace-package subpaths of `shared`) and 26 path words in heading comments, titles and shell lines are now checked.
- First run on the pages found 9 mismatches per locale; all were gaps of the check, not of the pages: `#vendor/types/types.js` (7, the file is `types.d.ts`: `.js` now also matches `.d.ts`), and three files the reader writes (`src/endpoints/notes.ts`, `shared/example/…` of the scheduler example, the `app/http/api-key-guard.ts` sketch), added to `TUTORIAL_PATHS` with reasons.
- By hand: `#vendor/types/typez.js` in `guide/first-endpoint.md` → `first-endpoint.md:117 — \`#vendor/types/typez.js\` does not exist`; `shared/responsez`in`backend/adding-a-feature.md`→`:313 — \`shared/responsez\`: no export ./responsez in packages/shared/package.json`; pages restored.
