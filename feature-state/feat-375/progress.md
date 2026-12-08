# feat-375 progress

Ф3 of `docs/plan/template-simplification-plan.md` moved backend code into `app/features/<name>/`;
links in `documentation/` (both locales) and `.claude/skills/` that point at pre-move paths under
`packages/` are repointed to the current files. Branch `docs/feat-375-stale-doc-links` (solo mode).

## Current state

Links fixed, PR open; waiting for the full `make check` and review.

## Method

A scratch script (not committed) extracts every `packages/...` path from GitHub `blob|tree/<ref>/`
URLs, relative `../packages/...` links and plain-text paths in `documentation/**` and
`.claude/skills/**`, and tests each with `git cat-file -e <ref>:<path>` (`origin/dev` for `main`/`dev`
links, the pinned sha otherwise). A second pass checks `app/...`, `#app/...` and `src/...` paths
without the `packages/` prefix.

Result on `origin/dev`: 16 broken links (8 per locale), all to two files moved by feat-372:

- `services/notifications/push-subscription-service.spec.ts` →
  `features/push-subscriptions/push-subscription-service.spec.ts`
- `repositories/notifications/push-subscription-repository.spec.ts` →
  `features/push-subscriptions/push-subscription-repository.spec.ts`

Per page (each in `documentation/backend/` and `documentation/en/backend/`): `testing.md` 2,
`repositories.md` 2, `services.md` 1, `web-push-notification.md` 1, `adding-a-feature.md` 1 (the
sentence cites it as a barrel-mock example, which the moved spec no longer is: the example became
`services/auth/sign-in-methods-service.spec.ts`, which mocks `#app/repositories/index.js`). In
`services.md` and `repositories.md` the quoted snippet now mocks `./push-subscription-repository.js`
as the file does, and the sentence names the feature-folder variant next to the barrel.

Not broken (left as is): ignored or generated paths (`.env`, `dist/`, `public/`), files the
tutorials ask the reader to create (`hello`, `note`), test fixtures in
`documentation/scripts/verify/lib.test.mjs`, the link pinned to `8f3479f` in `caching-etag.md`
(exists at that commit).

## Evidence of Completion

- Link checker after the fix: 3121 references, 0 broken links (the 32 remaining "missing" plain-text
  paths are the not-broken categories above).
- `pnpm format:check`: clean.
- `pnpm docs:build && pnpm docs:verify`: build complete, `verify-dist: all checks passed`.
- `pnpm --filter documentation test`: 34 tests, 34 pass, 0 fail, 0 skipped.
- Full `make check` deferred for sequencing (another feature's `make check` runs on this machine);
  to be run before merge. Docs-only change: no code, no PG/Redis/e2e scope.
