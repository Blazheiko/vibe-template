# feat-455: Ф5 documentation fixes

## State

In progress (owner: claude). Branch `feat/feat-455-f5-docs` from `origin/dev` @ 2816c771.

Scope: the audit of the public docs of the Ф5 features (feat-445…450) on dev @ 2816c771, both
locales, plus one code change: `success-status.spec.ts` derives the expected success statuses
from the route table instead of a hand-kept table.

## Baseline

`./init.sh` (make init → make check): every package suite green (backend 330 files / 4590 tests,
frontend 150 / 2071, landing 6 / 103). The run ended red only in `scripts/new-project.test.mjs`
("the template checkout is unchanged"): I had started editing docs in the worktree while the
check ran, and that test compares `git status` before and after. Self-inflicted, not a baseline
defect; the final `make check` runs on a still tree.

## Items

Each claim was re-checked against the code on this branch before the fix; both locales each.

| #    | Item                                    | Status           | Notes                                                                                                                                                                                                                                                                                                              |
| ---- | --------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | middlewares.md custom-middleware recipe | fixed            | three required steps: `describeMiddleware` (`{}` for one that answers nothing; `kernel-middleware-docs.spec.ts` fails otherwise), the name in `HttpMiddlewareName`, the route; `MiddlewareDoc` fields incl. `unlessRoute`                                                                                          |
| 2    | queue keys in deploy docs               | fixed            | Dokploy Environment step, deployment.md checklist, security.md checklist; `queue:keys`, `node dist/scripts/queue-keys.js`, the `openssl` lines; losing the key                                                                                                                                                     |
| 3    | old token-email / reset behaviour       | fixed            | repositories.md (`afterIssue` in the token transaction via `issueTokenWithEmail`, failure rolls both back); auth.md (reset enqueued as `auth.password-reset-request`)                                                                                                                                              |
| 4    | getting-started SMTP row                | fixed, corrected | verified: forgot-password enqueues and logs nothing; registration/resend log `warn` `Verification email not enqueued` (with the reason), not `Mail not configured: notice not enqueued` as the audit said; notices log `info` `Mail not configured: notice not enqueued`; link-email answers a configuration error |
| 5    | testing.md setupFiles, redis import     | fixed            | two setup files, strict reason mode explained (links /backend/errors); `lazyConnect` + `connectMainRedis()`                                                                                                                                                                                                        |
| 6    | implemented-features                    | fixed            | queue row Partial (feat-448/449, push direct); retention row names `queue-jobs-retention` (+448)                                                                                                                                                                                                                   |
| 7    | new-project.md                          | fixed            | counted: base 2 (`init`, `queue_jobs`), full 6; `.env` with queue keys (`initEnv` in new-project.mjs)                                                                                                                                                                                                              |
| 8    | database.md                             | fixed            | `20261215100042_queue_jobs` row; "end of chain" sentence; `last_error` nullable                                                                                                                                                                                                                                    |
| 9    | notifications.md id                     | fixed            | id is the page key inside the opaque cursor, link to pagination                                                                                                                                                                                                                                                    |
| 10   | ADR 0009 stop order                     | fixed            | `pause()` first, as in `vendor/start/shutdown.ts`                                                                                                                                                                                                                                                                  |
| 11   | after-pull steps                        | fixed            | queue.md warning + `make db-migrate`; getting-started "After pulling updates" note next to "Next time"                                                                                                                                                                                                             |
| 12   | non-200 success status recipe           | fixed            | routing.md (two steps, below the Documentation table), adding-a-feature.md, openapi.md (204 not listed; documented, `SuccessStatus` not extended)                                                                                                                                                                  |
| 13   | queue observability                     | fixed            | new "Job queue" section: fixed worker messages by level (verified strings), dead-job reporter tags `queueJob`/`code`, SQL for dead jobs, `queue:retry`                                                                                                                                                             |
| 14   | factories in generator docs             | fixed            | gen-resource.md row, adding-a-feature.md; testing.md snippet with import and where `db` comes from; `nextPhone()` caveat                                                                                                                                                                                           |
| 15   | multi-part keyset recipe                | fixed            | `::text` + `DateStyle=ISO`, own `parse`, `AUDIT_CURSOR_FORMAT` reference                                                                                                                                                                                                                                           |
| 16   | error reasons frontend/shared           | fixed            | frontend/index.md `errorText`; shared/index.md `reasons.ts`; controllers.md and testing.md link /backend/errors                                                                                                                                                                                                    |
| 17   | glossary, architecture                  | fixed            | four terms; queue engine in the Core row and architecture.md (both mentions)                                                                                                                                                                                                                                       |
| n1   | errors.md "never 500"                   | fixed            | "In `normal` mode…"                                                                                                                                                                                                                                                                                                |
| n2   | repositories.md Promise.all             | fixed            | `listAdminUsers` in the repository; history in `admin-online-history-service.ts`                                                                                                                                                                                                                                   |
| n3   | queue.md shutdown errors                | fixed            | `Invalid shutdown configuration: ...`                                                                                                                                                                                                                                                                              |
| n4   | configuration.md QUEUE_PAYLOAD_KEYS     | fixed            | "always, in this template"                                                                                                                                                                                                                                                                                         |
| n5   | deployment.md prod-local                | fixed            | throwaway keys when none set                                                                                                                                                                                                                                                                                       |
| n6   | services.md                             | fixed            | `queued-email-service.ts` as the entry point of every mail                                                                                                                                                                                                                                                         |
| code | success-status.spec.ts                  | done             | no hand table; see below                                                                                                                                                                                                                                                                                           |

### success-status.spec.ts

The spec mocks `#app/http/contract-route.js` around the real module: `defineRoute` and
`defineAuthenticatedRoute` record each route (contract method and path, `successStatus`, and its
own handler: the one `fromResult` adapts, before `defineAuthenticatedRoute` wraps it). Every app
module that assigns `responseData.status = 2xx/3xx` (not 200) is imported and its exported
functions are traced back to it. Checks: the recorded declarations equal the serialized route
table; every (module, status) assignment has a route whose handler is exported by that module
and declares that status; a handler's own source sets no non-200 status its route does not
declare; a declared status is set by its handler; each declared status replaces 200 in its
OpenAPI operation; no other operation lists 201/202/302; a redirect has `Location`.

Proved by hand, each reverted: removing `successStatus: 201` from the KB create route fails two
tests; removing the oauth callback's `successStatus: 302` fails the handler test (the module
test still passes because the redirect route of the same module declares 302, which is why the
handler-level test exists); adding `successStatus: 201` to `providers` fails "a declared status
is set by the handler"; a `fromResult` handler (notifications `readAll`) setting 202 without a
declaration fails two tests and passes once declared.

## Evidence of Completion

- `make check`: exit 0 (after all edits, on a still tree). documentation 51/51, shared 177/177,
  landing 6 files / 103 tests, frontend 150 / 2071, backend 330 / 4593 (4590 on the baseline:
  the success-status spec has 7 tests instead of 4), scripts 257/257, 0 failed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: build complete, `verify-dist: all checks passed`.
- Every new anchor link checked against the built HTML ids (both locales); the double-backtick
  code spans and the new tables render as intended.
- `make test-pg` / `make test-redis` not run: no PG or Redis code changed (only a unit spec and
  docs).
- Golden path by hand: read the changed pages in both locales in the md and the built site.

## Review fixes

| #   | Review item                                            | Status | Notes                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | the docs overstate what success-status.spec.ts catches | fixed  | routing.md (both locales) and the spec's header now say: only a status the handler assigns as a literal in its own body; a status set through a helper (`redirectToError`), a variable or a constant is not checked. The optional stronger module test was not added: a handler that sets its status only through a helper cannot be told apart from one that sets nothing without reading the helper, so it would not be robust |
| 2   | `QUEUE_DEDUPE_KEY` qualifier                           | fixed  | verified `dedupeHmac: true` in password-reset-service.ts and the check in queue-config-check.ts                                                                                                                                                                                                                                                                                                                                  |
| 3   | stale "`make env` never rewrites `.env`"               | fixed  | configuration.md and routing.md (both locales), README.md (both places; queue keys added to what `make env` fills). The configuration.md and routing.md lines ride in the commits of items 2 and 1                                                                                                                                                                                                                               |
| 4   | missing queue warning                                  | fixed  | `Queue: pending jobs of unknown names not counted` (worker.ts:413, string checked)                                                                                                                                                                                                                                                                                                                                               |
| 5   | auth.md SMS bullet                                     | fixed  | the email-reset sentence moved to the end of the bullet                                                                                                                                                                                                                                                                                                                                                                          |
| 6   | queue_jobs checks                                      | fixed  | "max attempts" added (`jobs_max_attempts_check`)                                                                                                                                                                                                                                                                                                                                                                                 |
| 7   | long comment line in the spec                          | fixed  | header comment rewrapped                                                                                                                                                                                                                                                                                                                                                                                                         |

After the fixes: `make check` exit 0 (documentation 51/51, shared 177/177, landing 6/103, frontend 150/2071, backend 330/4593, scripts 257/257, 0 failed, 0 skipped); `pnpm docs:build && pnpm docs:verify` pass.

## Notes for Next Session

(none yet)
