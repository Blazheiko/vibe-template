# feat-438 progress

PR 9 of `docs/plan/backend-app-vendor-split-tasks.md` (step G): the architecture documentation for the
final structure.

## State

Done; evidence below.

## Changes

- `documentation/backend/architecture.md` (uk + en):
    - the intro;
    - the "vendor/ and app/ split" table, now with the core (`start`, `routing`, `validation`,
      `scheduler`, `utils`, contracts/types/constants) and the application (`features`, `modules`,
      `shared`, `http`, `realtime`, `scheduler`, `ports`, `start`);
    - a new section "Межа vendor/app" / "The vendor/app boundary": what the core receives through
      its entry calls, and how `layering.spec.ts` checks the boundary.
- `packages/backend/README.md`: the Project Structure tree for the final layout, a boundary note
  under Layer Responsibilities, and a pointer from Adding a New HTTP Endpoint to `gen:resource` and
  `adding-a-feature.md`.
- `guide/project-structure.md`, `guide/how-backend-works.md` (uk + en).
- Glossaries: `GLOSSARY.md` gains a "Будова бекенду" section (Ядро, Спільний код, Realtime, Точка
  складання), and `reference/glossary.md` (uk + en) the same four terms.
- `AGENTS.md`: the backend structure line (core and application folders, suffix layers, link to
  `architecture.md`) joined with the boundary line.
- Skills, read in full against the tree: every path they name exists. `backend-feature` gains the
  placement rule (feature / `app/shared/<domain>` / module, nothing in `vendor/`); `scheduled-job`
  was updated in steps D and E1.

## Evidence of Completion

- `make check`: exit 0 (backend 4364, frontend 2052, landing 103, shared 171, documentation 41
  including the code-link check, scripts 248).
- `pnpm docs:build && pnpm docs:verify`: passed. The first verify found the anchors of the new
  section with an arrow in the heading; renamed to "vendor/app".
- The structure in `architecture.md`, the README and `project-structure.md` matches
  `ls packages/backend/src/{vendor,app}`, checked by hand.
