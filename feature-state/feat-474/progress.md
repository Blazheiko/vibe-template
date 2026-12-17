# feat-474: verify-skills checks commands and sidebar groups

## State

Review on `chore/feat-474-verify-skills-commands`. Plan: `docs/plan/project-skills-recommendations.md`
(«Інструменти для скілів»).

## Done so far

- `scripts/verify-skills.mjs`: commands from backticked spans and shell fences (a fence comment
  only when it is a command: `# make gen-resource …`, not `# make sure`); `make <target>` against
  the root Makefile, `pnpm <script>` against the root package.json or the package of
  `--filter <name>` / `-C <dir>` (pnpm builtins, `-r`, multi-package filters and placeholders
  skipped); group ids listed after `sidebarGroups` against `documentation/.vitepress/config.ts`.
- `scripts/verify-skills.test.mjs`: +6 tests (14 in all).
- `scripts/check-fast.mjs`: runs verify-skills when the Makefile, a package.json or the docs config
  changes (+ test assertions).
- Docs: `documentation/{,en/}reference/{make,scripts}.md`, Makefile help, AGENTS.md,
  `docs/agents/skills.md` (commands too; template-only names without backticks), plan status.
- Found by the new check in a base project: `template-module` named `make new-project`, a
  template-only target; now written without backticks like the skill's other template-only names.

## Baseline

`./init.sh` green on `origin/dev` @ `537cfa85` (landing 103, frontend 2172, backend 4632, root
scripts 281).

## Evidence of Completion

- `make check` exit 0 (template): shared 177, landing 103, frontend 2172, backend 4632,
  documentation 51, root scripts 287 (0 failed). After it only markdown changed (template-module
  step 6, skills.md): `make check-fast` passed, `verify-skills` ok.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Base project (`new-project --profile base` from the branch HEAD, `pnpm install`): `make check` exit 0:
  verify-skills ok, shared 177, landing 103, frontend 1633 (+3 skipped), backend 3956 (+21
  skipped), documentation 51, root scripts 245 (0 failed).
- By hand: renamed `make db-generate` → `db-gen`, a fence comment `# make gen-screen` → `gen-scr`,
  `pnpm check:i18n` → `i18n`, `pnpm --filter frontend test:e2e:live` → `e2e:live`, and dropped
  `tutorials` from the docs-page group list: each reported with file and line; restored → ok.
- Not run: e2e, `make test-pg` / `make test-redis` (no app, DB or UI code).
