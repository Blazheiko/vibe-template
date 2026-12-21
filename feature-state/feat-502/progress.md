# feat-502 — Docs content check reads paths inside code blocks

## State

Branch from origin/dev at 4574a832. Plan: docs/plan/documentation-snippets-plan.md, step 1.

## Plan

1. `fencedBlocksOf(text)` in `scripts/verify-skills.mjs`; `codeSpansOf` and `commandTextsOf` on top of it.
2. `content.mjs`: paths in code blocks (imports, a heading path comment, shell lines), workspace-package subpaths through `exports`.
3. Tests; fix the mismatches found in both locales.

## Evidence of Completion

Pending verification.
