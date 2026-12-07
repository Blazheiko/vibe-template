# feat-358 progress

Phase Ф0 of `docs/plan/template-simplification-plan.md`, comment part: source comments lose the
project-history markers whose plans left the tree in feat-357 (they stay at the tag
`history-2026-12`). Branch `chore/feat-358-comment-markers` from `origin/dev` after #1154.

## Baseline

No separate `./init.sh` run: `origin/dev` differs from the tree feat-357 verified (`make check`
exit 0, same test counts as below) only in `feature_list.json` and the removal of
`feature-state/feat-357/`. The `make check` of this branch is the gate.

## Approach

1. **Mechanical pass** (script, comment lines only: `//`, `/* */`, `*`, `<!-- -->`, `#` in
   shell/YAML/Dockerfile): a leading `feat-NNN (…): ` / `Р13: ` is dropped and the next word
   capitalised; parentheses holding only markers (`(feat-096)`, `(feat-245, Р3)`,
   `(docs/plan/…, Р7)`) are dropped; `. feat-104: the …` becomes `. The …`; a comment line left
   with nothing is removed. 2697 lines in 911 files, tests and e2e included.
2. **Manual pass** on non-test source for the forms the script leaves (a marker inside a
   sentence, "since feat-118 …", a reason in the same parentheses), and on the root configs.
3. **Guard:** a script prints every changed TS/JS file with comments removed (TypeScript printer,
   `removeComments`) and compares it with HEAD; Vue/CSS/YAML/shell are compared with comments
   stripped by pattern. Checked to catch a deliberate code edit in a `.ts` and a `.vue` file.

Manual pass: 128 backend files and 119 files in frontend, shared, api-playground, landing and
`scripts/` (two agents on disjoint paths), plus the root configs (`Dockerfile`,
`docker-compose-prod.yml`, `.dockerignore`, `.github/`, `eslint.config.ts`). Review and issue ids
(`L-18`, `G3`, `T39`, "code-issues item N", "second review") and dead paths
(`docs/plan/…`, the deleted analysis reports, `feature-state/…`) went with the markers. ADR
references stay (`ADR 0006, Д-WS1`, `ADR 0007 Р10` are decisions inside the ADRs).

Not only comments, deliberately (the guard lists exactly these six files):

- `packages/backend/src/app/routes/http-routes.ts`: `(feat-NNN)` dropped from 28 route
  `description` strings (shown by api-playground; no test reads them).
- `eslint.config.ts`: `(feat-322)`, `(feat-328)`, `(plan Р7)` dropped from lint messages.
- Markdown: `packages/backend/src/scripts/README.md` (included by the docs site),
  `packages/frontend/README.md`, `components/ui/README.md`, `composables/README.md`.

Kept, with reasons:

- two applied migrations (`…_audit_events/migration.sql`,
  `…_users_staff_role_verified_email/migration.sql`): applied SQL is not edited;
- `E2E_MOUNT_ERROR_MESSAGE = 'feat-280 e2e: …'` (a string the e2e suite matches) and the
  `'feat-044 check ms'` column key of `bench-response-check.ts`;
- lint messages `(feat-193)` in the frontend and landing ESLint configs and `(feat-325)` in
  `scripts/eslint-rules/no-json-parse-cast.mjs`;
- markers in test files beyond what the mechanical pass removed (732 `feat-NNN` left in tests,
  e2e and configs, from 3491).

An audit re-ran the mechanical pass on HEAD and listed every word it removed that is not a
marker: 5 lines, all `/` between two feature ids or "roles plan". Some comments it shortened keep
their old line breaks (a short first line); they were not reflowed.

## Evidence of Completion

- `make check` (2026-12-07): exit 0. Tests passed: backend 4171, frontend 2017, api-playground
  129, landing 103, shared 168, documentation 26, scripts 140 (unchanged counts; no test logic
  changed).
- `pnpm docs:build && pnpm docs:verify`: exit 0, `verify-dist: all checks passed`.
- Guard: 978 changed files, the only ones with changes outside comments are the six listed
  above.
- Non-test source (`packages/*/src`, landing): 5 `feat-NNN` left, all listed above (was ~1700).
- PG / Redis / e2e suites: not run; the only runtime change is the text of route descriptions.

## Golden path

`git grep -cE "feat-[0-9]+" -- 'packages/*/src' ':!**/*.spec.ts' ':!**/*.test.ts' ':!**/__tests__/**'`
shows the remaining references; each kept one carries meaning (listed above).

## Current state

Done; ready for review.
