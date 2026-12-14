# feat-454 — Project skills: question guard, references, path check

Fix the findings of the skills audit: `backend-feature` must not start a feature on a question,
its long sections move to `references/`, history ids leave the skill text, and a check in
`make check` keeps every repository path named by a `SKILL.md` existing.

## State

Implemented; PR open.

## Evidence of Completion

- `./init.sh` on the branch base: green (exit 0).
- `make check` on the final commit: exit 0; `verify-skills: ok`; backend 309 files / 4417 tests, frontend 149 / 2063, landing 6 / 103, script tests 256 pass / 0 fail / 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- `node --test scripts/verify-skills.test.mjs`: 8 pass; `scripts/check-fast.test.mjs`: 14 pass.
- No PG/Redis code changed: `make test-pg` / `make test-redis` not in scope.
- Golden path by hand: a `PROFILE=base` project (`scripts/new-project.mjs --no-lockfile`) with the skills of `origin/dev` fails `verify-skills` with 11 problems (among them `features/push-subscriptions/`, `features/prompts/`, `app/modules/`, the angle brackets in the description); with the new skills it passes. Claude Code lists the new `backend-feature` description after the edit.
