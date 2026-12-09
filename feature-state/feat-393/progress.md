# feat-393 — gen:resource --remove never deletes a hand-edited migration without --force-edits

Status: in_progress. Branch `fix/feat-393-remove-edited-migration`, from `origin/dev` at 5e2a98fd.

## Finding (external review, Ф3)

In a temporary copy: `pnpm gen:resource <name>`, then the `title` length changed in the generated
`migration.sql`, then `--remove`: it succeeded and deleted the edited migration.
`migrationProblems` only limits the set of statements; it never compares the folder with what
the generator wrote. Every other generated file carries a sha256 marker (feat-389).

## Plan

1. At generate time the migration folder is sealed: a marker comment on the first line of
   `migration.sql` with the SHA-256 of the whole folder (`migration.sql` with the hash left out,
   `snapshot.json`, any other file drizzle-kit writes there).
2. `--remove`: folder hash differs, or no hash → refuse naming the folder and the files
   (unless `--force-edits`); chain, shared-branch and transactional checks unchanged.
3. Tests: edited `migration.sql`, edited `snapshot.json`, added file; `--force-edits` removes.
4. Real drizzle-kit run: generate → drift check → migrate a throwaway DB → edit SQL → remove
   refuses.
5. Docs (uk + en gen-resource.md), backend-feature skill.

## Evidence of Completion

(filled in below as the checks run)
