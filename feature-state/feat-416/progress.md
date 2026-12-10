# feat-416 — new-project --in-place: rollback, .env image, template commit tree

Task list: docs/plan/template-simplification-f4-tasks.md (Виправлення після рев'ю Ф4, feat-416).

## State

- Started 2026-12-10 from origin/dev 0907e415. `./init.sh`: every step green except one known load-timing failure
  (`upload-limits.transport.spec.ts`, backend 4288/4289).

- Done: `scripts/change-plan.mjs`: the journal's undo runs every step and throws all failures together
  (`undoAndThrow` lists each with the manual-recovery hint); an undo step whose file is unchanged is skipped (the
  failing deletion in a read-only folder was the step that aborted the rollback); `applyPlan` refuses a plan with an
  unwritable path before the first step (`unwritablePaths`; `preflight: false` for the undo tests).
  `scripts/new-project.mjs`: a kept `.env` is reconciled (`reconcileEnv`): POSTGRES_IMAGE of the profile; a value still
  the template's `.env.example` default (PGSQL_DB_NAME) takes the project's; missing APP_NAME / REDIS_PREFIX added;
  only names printed. Module variables live in `.env.optional.example`, which `make env` does not copy: nothing else
  to reconcile; unknown extra variables stay. `.template.json` records `template.tree` (every project, not only
  `--in-place`). `scripts/template-add.mjs`: `readRecord` requires `template.tree`; `templateSource` checks the
  commit's tree (with `--from` and fetched) before extracting; a record without the field is refused with the
  command to add it (no backward compatibility).
- Docs uk + en: `guide/new-project.md`, `guide/template-add.md`, `backend/modules.md`.

## Evidence of Completion

- Before the fix (`repro416.sh` on temp copies, `--template-repo` = this checkout, `--no-lockfile`):
    - F1: `chmod 555 modules/ai` → exit 1 "failed, and putting the tree back failed too", 4 tracked files left
      deleted (the reviewer's run: 230).
    - F2: `make env` then base → `.env.example` `postgres:16`, `.env` still `pgvector/pgvector:1.0.0-pg16-trixie`.
    - F3: `--template-commit` = HEAD~1 (another tree) → exit 0, written; `templateSource` took the modules from it.
- After: F1 exit 1 "changed nothing: these paths cannot be changed (permissions): modules/ai/", 0 deleted, status
  clean, generator present; F2 `.env` `POSTGRES_IMAGE=postgres:16`, `PGSQL_DB_NAME=acme`, APP_NAME / REDIS_PREFIX
  added, secrets kept, the change printed by name; F3 `.template.json` holds `tree` of the copy and `template:add`
  refuses: "the template commit … has the tree …, but .template.json records the tree …; nothing was changed".
- `make check`: exit 0 — backend 4289, frontend 2061, shared 171, api-playground 129, landing 103, scripts 240.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path by hand: fresh copy → `make env` (env-init) → `--in-place --profile base` with the lockfile step →
  `.env` reconciled → `pnpm install` → `pnpm template:add ai --from <this checkout>` exit 0 (tree check passed),
  migrations `…_init` + `…_ai_module`, `template.tree` kept in the record.
