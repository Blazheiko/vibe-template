# feat-499 progress

## Goal

Step feat-499 of `docs/plan/documentation-accuracy-plan.md`: make `reference/{toolchain,scripts,make,glossary}`,
`frontend/index`, `shared/index` and `landing/index` (both locales) match the code; sync the glossary with
`GLOSSARY.md` and add the terms the first-day pages link to.

## Plan

1. Re-verify each audit finding against the code.
2. Fix the pages in both locales.
3. Glossary: sync with `GLOSSARY.md`, state the source, add the first-day terms with anchors.
4. `pnpm docs:build && pnpm docs:verify`, prettier.

## Notes
