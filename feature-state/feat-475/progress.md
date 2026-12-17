# feat-475: Skill descriptions: triggers found by the trigger check

## State

Review on `chore/feat-475-skill-triggers`.

## Done so far

- `backend-feature`: description covers a new table with endpoints inside an existing domain and an
  extra route in an existing feature; a column with its route stays `db-migration`. New section
  "An extra route in an existing feature" (tutorial Steps 1, 2, 6–9, validation recipe).
- `feature-workflow`: adding one feature to the registry (description + a paragraph in Starting).
- `scheduled-job`: "periodic", not "background"; hourly and "in the background every hour"; names
  `background-job`.
- `docs-page`: documenting a variable, route, command or behaviour without the word page.

## Baseline

`./init.sh` green on `origin/dev` @ `81c1c5f4` (landing 103, frontend 2172, backend 4632, scripts 287).

## Evidence of Completion

- Trigger re-run (`claude -p`, claude-opus-5-5, worktree of the branch, Bash/Edit/Write/MCP denied,
  3 runs per query): 20/20 queries as expected in every run. The five misses now trigger 3/3: new
  `note_tags` table with endpoints → backend-feature, extra `GET /notes/stats` → backend-feature,
  one feature into the registry → feature-workflow, cleanup "in the background every hour" →
  scheduled-job, document `API_PATH_PREFIX` → docs-page. Guards unchanged: `is_pinned` + PATCH and
  a priority column → db-migration, background work → background-job, plan steps →
  plan-to-features, four near-miss questions → no skill. Before: those five 0/3, 0/3, 0/3, 1/3, 1/3.
- `make check` exit 0: shared 177, landing 103, frontend 2172, backend 4632, documentation 51,
  scripts 287 (0 failed); verify-skills ok.
- Base project (`new-project --profile base` from the branch): verify-skills ok.
- Not run: e2e, test-pg, test-redis, docs build (skills only, no app code or documentation/).
