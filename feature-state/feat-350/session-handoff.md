# feat-350 session handoff

Work goes task by task through `docs/plan/window-scroll-tasks.md`; the task table in
`progress.md` shows where it stopped. Firefox runs in Docker (see "Environment" in `progress.md`).

T0–T11 done; T12 checks done (Evidence of Completion in `progress.md`). Before `review`:

1. Owner decision on the Back drift on `/account` (finding in Evidence of Completion).
2. Physical iPhone check (owner), recorded in Evidence of Completion.
3. Implementation PR into `dev`; coordination PR `feat-350` → `review`.

Local e2e note: port 5173 may be held by another project's dev server; the projects `chromium`,
`webkit`, `Mobile Safari` then reach the wrong app. Run them with `CI=1 --retries=0` (preview on
4173 after `pnpm --filter frontend build`) or free the port.
