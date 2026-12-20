# feat-495 — Docs: first-day path accurate and beginner-friendly

## Goal

Plan section "feat-495" of `docs/plan/documentation-accuracy-plan.md`: fix the first-day pages (index,
guide/introduction, getting-started, project-structure, guide/architecture, http-request, http-response, pnpm,
workflow; both locales) against the code, and add the beginner-writing rules to the `docs-page` skill and
`workflow.md`.

## Plan

1. Re-verify each audit finding in the code; fix or note.
2. Real code samples through `@include` regions (push-subscription controller/transformer).
3. Beginner improvements: terms with glossary links, base profile vs modules, expected result per step.
4. Skill + workflow rules; `make verify-skills`, `pnpm docs:build && pnpm docs:verify`, prettier.

## Notes

- http-request / http-response: the walkthrough moved from `PUT /api/push-subscriptions/:id` to
  `PATCH /api/account/profile` (feature `account`, base profile). Reason: push is the `push` module;
  a `PROFILE=base` project removes its files, and an `@include` of a removed file breaks
  `docs:build`/`docs:verify` there (code links are skipped in a generated project, includes are
  not). The plan asked for an `@include` from `push-subscription-controller.ts` plus a module block;
  following the code, the example is now a base route. Regions added in account-controller.ts,
  profile-transformer.ts, account/routes.ts, shared contracts/account.ts, shared
  responses/account-controller.ts; the body schema is included whole. Paths added to docs.yml,
  markers to `INCLUDE_MARKERS` (verify-dist parses `<pre>` as raw HTML, so a marker is one Shiki
  token).
- index.md: real `AdminUserListItemSchema`; the typecheck error captured by renaming
  `name` → `fullName` in shared and running backend `tsc` and frontend `vue-tsc` (reverted);
  `getChatHistory(userId, { cursor, limit })`; init.sh = make init, CI only on the release PR to
  main; a module info block in "Що вже реалізовано".
- getting-started: the demo admin is seeded with a TOTP factor (`MFA_ENCRYPTION_KEYS` is generated,
  seed.ts prints `secret:`/`otpauth:`), so the admin sign-in asks for an authenticator code; the
  page now says so and offers the demo user. Expected outputs per step verified against
  new-project.mjs, Makefile `first-run`, seed.ts, create-database.ts, server.ts (`Listening …`),
  index.ts (`start success`), env-init.mjs. The `APP_UNIX_PATH` row: an empty value now means
  HOST:PORT (config/app.ts), row rewritten for a set value.
- pnpm.md: env-init.mjs adds missing `QUEUE_PAYLOAD_KEYS` / `QUEUE_DEDUPE_KEY` to an existing .env.
- project-structure: `shared/src/features/` is absent until `pnpm gen:resource` (exports
  `features/*/contract|schemas` already declared); `app/queue`, `vendor/queue`, `vendor/constants`;
  init.sh line.
- workflow: `check-i18n` and the skill check in the lists; backlog points at the registry and
  issue-tracker.md; new "Зрозуміло початківцю" section; docs-page skill step 4 + includes step 5.

## Evidence

- `pnpm docs:build && pnpm docs:verify`: verify-dist: all checks passed
- `make verify-skills`: ok
- `pnpm exec prettier --check` on changed files: clean
- `make check`, golden path on a clean clone: coordinator
