# feat-361 progress

Phase Ф1 of `docs/plan/template-simplification-plan.md`: docs sidebar and key pages from the
page tree. Branch `chore/feat-361-docs-tree` from `origin/dev` after #1161 (solo mode).

## Changes

- **Sidebar from the pages.** Each of the 108 article pages carries
  `sidebar: { group, order, label? }` in its frontmatter (a list when it is in two groups:
  how-backend-works, adding-a-feature). `documentation/.vitepress/sidebar.ts` reads the pages of a
  locale and builds the sidebars; `config.ts` keeps only the seven groups (localized titles, the
  roots they appear under) and the nav. The frontmatter was written by a script from the old
  sidebars, `label` only where it differs from the page's `# ` heading (26 of 112 entries).
  An unknown group fails the build.
- **`docs:verify` without page lists.** `KEY_PAGES` / `EN_KEY_PAGES` (about 115 hand-kept rows)
  are gone: every page but the homes is an article, its expected h1 is the heading of its source
  (`keyPagesOf` in `scripts/verify/lib.mjs`). New rule: an article needs a `sidebar` entry or
  `sidebar: false`.
- **Twin rule as a setting:** `TWINS = 'error' | 'warn' | 'off'` in `verify-dist.mjs`; `error` in
  the template (decision of 2026-12-07), an app switches it. `missingTwins` in the lib.
- AGENTS.md, the Workflow page (both locales) and the `backend-feature` checklist describe the
  new rule: a new page is one file per locale.

## Evidence of Completion

- **Sidebars unchanged:** both locales' resolved `themeConfig.sidebar`, dumped as JSON before and
  after: byte-identical.
- `make check`: exit 0. Tests passed: backend 4171, frontend 2017, api-playground 129, landing
  103, shared 168, documentation 29 (26 + 3 new), scripts 151.
- `pnpm docs:build && pnpm docs:verify`: exit 0, `verify-dist: all checks passed`.
- **Negative runs** (reverted): a page without a twin and without a build →
  `no en twin at en/guide/orphan-test.md`; `reference/author.md` without frontmatter →
  `no \`sidebar\` in the frontmatter`; `group: nope`→ the config throws`unknown sidebar group`.
- PG / Redis / e2e: not run; documentation only.
