# feat-471: screen generator, tutorial, skill

Task list: docs/plan/template-simplification-f6-tasks.md (section feat-471).

## State

- Done 2026-12-16. `pnpm gen:screen <name>` (`make gen-screen`, `scripts/gen-screen.mjs`) is the pair of `gen:resource`, with the same names: for a resource made by `gen:resource` it writes the view (`views/<Many>View.vue`: `usePagedList`, `UiDataTable`, `useApiForm`, `UiModal`, `UiConfirmDialog`), a route block in `router/index.ts`, a text group in `en`/`uk`/`pl`, a unit spec and a mock e2e spec (`mockContract`). `--remove` takes it back; the files and the two registration blocks carry a marker with the SHA-256 of what was written, `--force-edits` takes edited ones. All or none through `change-plan.mjs`. The anchors `// @gen-screen:routes` and `// @gen-screen:locales` were added to the router and the three locales.
- Docs: `documentation/{,en/}frontend/adding-a-screen.md` (sidebar group `packages`), rows in `reference/make.md`, `reference/scripts.md`, `frontend/architecture.md`, a bullet in `shared/index.md`; skill `.claude/skills/frontend-screen/SKILL.md`. The plan marks Ф6 done with its deviations.

## Evidence of Completion

- `gen-screen.test.mjs` (12, no Prettier, a temp tree): names; arguments; the anchors of this tree; refuses without the contract files, a taken path / route name / text group / file / anchor; writes and seals the files and blocks, the second run refuses; a fault half-way puts every file back; `--remove` leaves the tree byte-identical and the screen can be generated again; a hand edit of a file or a block is refused (`--force-edits` takes it out); the three languages differ from English.
- On this tree, `pnpm gen:resource demo-items` then `pnpm gen:screen demo-items`: `make check` exit 0 (frontend 2174, backend 4643, landing 103; `/login` 145.0 of 147.5 KB; i18n 812 keys), `pnpm --filter frontend test:e2e` 280 passed (the generated mock spec included). Then both `--remove`: the tree is as before, except the four anchor lines.
- A `PROFILE=base` project (`profiles.sh new base`, offline install): `gen:resource demo-items` + `gen:screen demo-items`, typecheck clean, eslint clean, the generated unit spec 6 passed, the generated mock e2e 1 passed, `i18n:check` ok.
- `pnpm docs:build && pnpm docs:verify` passed; documentation tests 51/51; `make verify-skills` ok; `make verify-makefile` 69 targets.
- Not done: a live spec (a round trip through the backend and the database) is not generated and was not run: it needs the data rules of the resource. Not clicked through in a browser; the mock e2e drives the list, create and delete in Chromium.
- Acceptance of Ф6: a new "list + edit" screen is 5 logical parts (the view, the route, the three locales as one, the two specs); the files are 7 edits and new files by count (3 new, 4 edits).

## Notes for Next Session

- The generator supports the standard resource (a `title` and a `body`). A reshaped resource needs the view edited by hand; extending the generator to read the schema is a separate step.
- The `uk` / `pl` blocks hold the English nouns in `«»`: they are for the user to translate.
