# feat-414 — new-project --in-place safety

Task list: docs/plan/template-simplification-f4-tasks.md (Виправлення після рев'ю Ф4, feat-414). Review of Ф4,
findings 1–3; the release PR #1229 fails `quality` on finding 2.

## State

- Started 2026-12-10 from origin/dev 70b555e3; `./init.sh` green.
- Findings 1–3 reproduced by hand before the fix (see Evidence).

## Evidence of Completion

- Before the fix (`repro.sh` on temp copies of this tree, `--template-repo` = this checkout, `--no-lockfile`):
    - F2: `git clone --depth=1 file://…` → 1 commit, shallow true, `inPlaceProblem` → null (accepted).
    - F1a: a copy with `packages/backend/.env` holding `MY_SECRET=keep-me` → exit 0, `.env` overwritten (0 matches).
    - F1b: a non-empty ignored folder `.template.json/` (in `.git/info/exclude`) → exit 1 "Cannot overwrite directory
      … with non-directory", 1917 tracked files left deleted, `scripts/new-project.mjs` gone.
    - F3: `--template-commit 70b555e3` → exit 0, `.template.json` holds `"commit": "70b555e3"`.
