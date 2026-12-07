# feat-363 progress

Review fixes of Ф1 (feat-359…362). Branch `chore/feat-363-f1-review-fixes` from `origin/dev`
@ 8fa511e6 (solo mode).

## Findings and fixes

1. **P1 · check-fast skipped changes.** Reproduced in a temporary repository: a deleted backend
   file and an edit to `файл.ts` gave no backend step (the deleted path was dropped by
   `existsSync`, the Unicode one came quoted from git). Fix: paths read with
   `git diff --name-status -z --no-renames` and `git ls-files -z`; deleted files kept to choose
   packages (not formatted or linted); a workspace-wide input (root `package.json`,
   `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `tsconfig.json`, `.nvmrc`)
   checks every package and the script tests; an ESLint config (any `eslint.config.*`,
   `scripts/eslint-rules/`) runs the full `pnpm lint`, a Prettier config the full
   `format:check`. Base: `BASE`, else `origin/dev`, else `origin/HEAD`, else exit 2 asking for
   `BASE` (checked in a repository without a remote and with one whose default is `main`).
   `make check-fast BASE=…` passes the variable. 13 tests, among them a real-repository test with
   a deleted, an edited Unicode and an untracked Unicode file.
2. **P1 · finished rows stayed in the registry.** The last commit of a feature now moves its row to
   `docs/history/features-archive.json` as `{ id, name, status, prs, evidence }`; team mode's
   "Mark done" PR does the same. feat-357…362 moved there; the registry holds open features only.
   `docs/agents/workflow.md`, `team-mode.md`, `issue-tracker.md`, AGENTS.md, the Workflow page
   (both locales) and `schema.archive` say so.
3. **P2 · `make env` could overwrite a `.env` created meanwhile.** `initEnv` creates the file with
   `flag: 'wx'` and treats `EEXIST` as "already there". A test makes another run write `.env`
   between the start and the write: the old code replaced it (test failed), the new one keeps it.
4. **P2 · sidebar build and docs:verify disagreed.** One parser, `.vitepress/sidebar.ts`
   (`pageOf`, `allPages`), used by the build and imported by `verify-dist.mjs` (Node 24 type
   stripping). `sidebar: []` throws ("use `sidebar: false`"); a locale is only a folder in
   `SECOND_LOCALES` (`ui/example.md` is a root page); the twin check uses the same list. 6 new
   tests in `scripts/verify/sidebar.test.mjs`; the resolved sidebars are still byte-identical.

## Evidence of Completion

- `make check`: exit 0. Tests passed: backend 4171, frontend 2017, api-playground 129, landing
  103, shared 168, documentation 34 (29 + 5 net new), scripts 158 (151 + 7 new).
- `pnpm docs:build && pnpm docs:verify`: exit 0, `verify-dist: all checks passed`.
- PG / Redis / e2e / workflows: not affected.
