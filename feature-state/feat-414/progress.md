# feat-414 — new-project --in-place safety

Task list: docs/plan/template-simplification-f4-tasks.md (Виправлення після рев'ю Ф4, feat-414). Review of Ф4,
findings 1–3; the release PR #1229 fails `quality` on finding 2.

## State

- Started 2026-12-10 from origin/dev 70b555e3; `./init.sh` green.
- Done: `inPlaceProblem` refuses a shallow clone first; `findTemplateCommit` fetches into a temporary bare repository
  (a `--depth` fetch made the checkout itself shallow); `replacementPlan` lists conflicts with local untracked/ignored
  files before any write (an existing `packages/backend/.env` is kept, no new secrets); the replacement goes through
  `applyPlan` (`deletesFirst`, modes written and restored by the journal), all or none; `--template-commit` takes a
  full 40-hex SHA only. Tests deterministic (small temp repos for history/shallow). Docs uk + en.
- Template commit check against the copy in template:add: not done — the project tree is stripped and renamed, so it
  can never equal the template commit's tree; `.template.json` is validated by format only.

## Evidence of Completion

- Before the fix (`repro.sh` on temp copies of this tree, `--template-repo` = this checkout, `--no-lockfile`):
    - F2: `git clone --depth=1 file://…` → 1 commit, shallow true, `inPlaceProblem` → null (accepted).
    - F1a: a copy with `packages/backend/.env` holding `MY_SECRET=keep-me` → exit 0, `.env` overwritten (0 matches).
    - F1b: a non-empty ignored folder `.template.json/` (in `.git/info/exclude`) → exit 1 "Cannot overwrite directory
      … with non-directory", 1917 tracked files left deleted, `scripts/new-project.mjs` gone.
    - F3: `--template-commit 70b555e3` → exit 0, `.template.json` holds `"commit": "70b555e3"`.
- After the fix (same script): F2 refused "is a shallow clone (git clone --depth) … Clone the repository again
  without --depth."; F1a exit 0, `.env` still `MY_SECRET=keep-me`; F1b exit 1 "nothing was changed: … `.template.json/`:
  a local folder where the project has a file", 0 tracked files deleted, generator present, status clean; F3 exit 1
  "--template-commit must be the full 40-character SHA", no `.template.json`; the full SHA → written as is.
- `make check`: exit 0 — backend 4288, frontend 2060, shared 171, api-playground 129, landing 103, scripts 235 (first
  run: one load-timing failure in `upload-limits.transport.spec.ts`, backend untouched; rerun green).
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path by hand: a "Use this template" copy (origin set, no `.env`) → `--in-place --profile full --template-repo
<this checkout>` with the lockfile step → exit 0, `.env` created 600, `init.sh` 755, 5 migrations, the checkout not
  shallow, check-names clean.
