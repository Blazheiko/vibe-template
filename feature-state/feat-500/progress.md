# feat-500 — docs content check in docs:verify

Plan: `docs/plan/documentation-accuracy-plan.md`, section "feat-500".

## Goal

`pnpm docs:verify` fails with `file:line — what is wrong` when a page of `documentation/` (both
locales) names a `make` target, a `pnpm` script, a repository path or an `@include` region that
does not exist, or links to a GitHub path of the template that does not exist.

## Plan

1. A module `documentation/scripts/verify/content.mjs` (Node built-ins only), sharing the command
   parsing of `scripts/verify-skills.mjs` and the link parsing of `code-links.mjs`.
2. A CLI `documentation/scripts/verify-content.mjs` chained in `docs:verify`.
3. Fixture tests for every failure kind (documentation package tests, run by `make check`).
4. Fix the broken references it finds (not on the pages owned by feat-497).
5. Describe the check in `documentation/guide/workflow.md` (both locales) and the `docs-page` skill.

## Notes

- Dependency feat-497 (backend core pages) is still in progress in another branch: the check is
  built against the current `origin/dev`; the coordinator merges `dev` and reruns it after
  feat-497 lands.

## Done

- `documentation/scripts/verify/content.mjs` + CLI `documentation/scripts/verify-content.mjs`;
  `docs:verify` is now `node scripts/verify-content.mjs && node scripts/verify-dist.mjs` (about
  0.3 s, Node built-ins only). It imports the command parsing of `scripts/verify-skills.mjs`
  (`commandsOf`, `commandProblem`, `packagesOf`, now exported) and `codeLinksOf` of
  `code-links.mjs`.
- `scripts/verify-skills.mjs`: a quoted argument is one word (`make services-up ARGS="redis s3"`
  no longer reads `s3` as a target), trailing punctuation ends a make command (`make init: …`),
  and `--filter documentation` resolves (workspace package outside packages/).
- Rules found while running it on the docs, all generic: build output (`dist/`) and `::: warning
План/Plan` blocks are not checked; a bare `pnpm <script>` missing at the root passes when a
  workspace package has it (container commands run in packages/backend, Playwright's webServer in
  packages/frontend); `<!--@include: …-->` inside an inline code span is syntax, not an include.
  `TUTORIAL_PATHS`: hello (first-endpoint), notes (adding-a-feature, gen:resource), products
  (adding-a-screen, gen:screen).
- Docs fixed (both locales): `shared/errors/reasons.ts`, `shared/ws-client/envelope.ts`,
  `shared/contracts/ws.ts` → `shared/src/...` (testing, glossary, websocket); `api/auth.ts` →
  `endpoints/auth.ts` (how-backend-works); the scheduler and passkeys-MFA plans are linked in the
  archive tag `history-2026-12` (scheduler, mfa); reference/scripts (`docs:verify` command),
  backend/testing (documentation tests).
- Described in `guide/workflow.md` ("Перевірка змісту" / "Checking the content") and the
  `docs-page` skill.
- `SKIPPED_PAGES` holds a TODO(feat-497) entry for `backend/routing.md` (both locales): it names
  `shared/contracts/ws.ts`, also on the feat-497 branch (PR #1349, line 278). The coordinator
  removes the entry after merging feat-497 (and fixes that span), then reruns `pnpm docs:verify`.

## Evidence

- `node --test documentation/scripts/verify/content.test.mjs`: 17 pass (fixtures for a missing
  make target, pnpm script, path, include file, include region, GitHub link; generated project;
  the CLI exits 1 with `file:line — …`; this repository passes).
- `pnpm --filter documentation test`: 68 pass. `pnpm test:scripts` (under the lock): 362 pass.
- `pnpm docs:build` (under the lock) and `pnpm docs:verify`: verify-content and verify-dist pass.
- `make verify-skills`: ok. Prettier check of the changed files: clean.
- Not run: `make check` (coordinator).
