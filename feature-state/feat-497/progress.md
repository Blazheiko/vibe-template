# feat-497 progress

Goal: backend core pages (index, architecture, routing, middlewares, request-lifecycle, controllers, services,
repositories, validation, errors; both locales) match the code.

Plan: plan section "feat-497. Ядро бекенду" in `docs/plan/documentation-accuracy-plan.md`: fix the listed errors,
shorten the repository and Session tables to links, open index and architecture with the layer chain and one request
traced through real files.

## Notes

- index, architecture: open with the layer chain and `PATCH /api/account/profile` traced through real files (links only;
  the code with explanations stays in guide/http-request and guide/http-response). The index tree is cut to the top
  levels plus `app/*` and `vendor/*` (doc-drift.test.mjs checks those). The architecture end-to-end example moved from
  `GET /main/init` (a hand-copied sample) to the account profile route; `allowInRecovery` and `sessionBootstrap` are
  now in the routing field table.
- routing: admin group example is `@include` of `features/admin/routes.ts#users-read-group` (new region); new "Сесія"
  field table (`allowInRecovery`, `sessionBootstrap`, `signedInBeforeBody`), `multipartFiles` row, `authenticatedGroup`
  and `permissions` explained; the avatar sample gained `signedInBeforeBody: true` as in the code.
- controllers: `mapControllerError` is `@include` of `controller-error.ts#map-controller-error` (new region; the old
  sample called a non-existent `report`); `login()` stub returns `null`; broadcast through
  `app/realtime/broadcast-service.ts`; 502/503/504 tags; Session table cut to the common members + link.
- repositories: summary table replaced by a domain list of files (module repositories under `::: info Модуль`); join and
  upserts described as they are; `DbExecutor` described without a count (14 today; a count would drift); pgvector
  sample matched to `searchByEmbedding`; the cursor-format release warning removed (history).
- validation: the register sample is a whole-file `@include` (`email: EmailInputSchema`).
- errors.md: the plan said `already_verified` does not exist; the code says otherwise: `sendVerificationEmail` returns
  `{ kind: 'already_verified' }` from `skip`. What did not exist is `{ kind: 'no_email' }` (a `badRequest` check), so
  that one was removed.
- New include sources added to `paths` in `.github/workflows/docs.yml` and to INCLUDE_MARKERS in
  `documentation/scripts/verify-dist.mjs`.
- Feature numbers and history phrases removed from all ten pages (both locales).

## Evidence

- `pnpm docs:build` (lock) and `pnpm docs:verify`: all checks passed.
- `pnpm --filter documentation test`: 51 pass.
- `vitest run error-reasons-doc.spec.ts controller-error.spec.ts`: 17 passed.
- `eslint` on the two backend files with new region comments: clean. `prettier --check` on changed docs: clean.
- Not run: `make check` (coordinator).
