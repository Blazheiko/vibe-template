# feat-495 — Docs: first-day path accurate and beginner-friendly

## Goal

Plan section "feat-495" of `docs/plan/documentation-accuracy-plan.md`: fix the first-day pages (index,
guide/introduction, getting-started, project-structure, guide/architecture, http-request, http-response, pnpm,
workflow; both locales) against the code, and add the beginner-writing rules to the `docs-page` skill and
`workflow.md`.

## Plan

1. Re-verify each audit finding in the code; fix or note.
2. Real code samples through `@include` regions (push-subscription controller/transformer).
3. Beginner improvements: terms with glossary links, base profile vs modules, expected result per step.
4. Skill + workflow rules; `make verify-skills`, `pnpm docs:build && pnpm docs:verify`, prettier.

## Notes
