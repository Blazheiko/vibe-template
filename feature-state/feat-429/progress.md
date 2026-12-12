# feat-429 progress

PR 1 of `docs/plan/backend-app-vendor-split-tasks.md`: step 0 (core boundary check, code-link check,
AGENTS.md line) + step A (`app/validate` → `vendor/validation`, `app/state` → `vendor/start`).

## State

Implemented; evidence below. Waiting for review / merge.

## Decisions

- Transitive check: a chain from a `vendor/` file through any folder outside `vendor/` and `app/`
  (not only `config/` and `database/`), shortest chain per reached `app/` file; it stops at the
  first `app/` file and does not walk through `vendor/`.
- Spec collector also reads `vi.doMock` and `vi.importMock` (superset of the plan's `vi.mock`,
  `vi.importActual`); a non-literal specifier fails the rule.
- `ws-message-validator.ts` moved with `vendor/validation` (imports only the validator and
  `vendor/types`); `app/start/index.ts` registers it from there.
- ADR 0001 point 2 keeps the decision (adapter apart from the contract) and records that the adapter
  now lives in the core.

## Boundary lists

- Before step A (from the graph): 10 direct pairs (8 files) + 2 chains (CSP, WS upgrade); 29 vendor
  specs with `app/` links (22 by imports, 7 by `vi.mock` only), as the plan counted.
- After step A: 3 direct pairs (`logger.ts`, `validate-response.ts` → error-reporter;
  `execute-httpMiddlewares.ts` → kernel) + 2 chains; 26 specs (classify-error, flatten-query lost
  their entries; handle-error-logging and server.spec kept only the route tables).

## Evidence of Completion

- Baseline `./init.sh` on the branch start: all steps green except 3 backend specs known to time out
  under load (`upload-limits.transport`, `auth-service.throttle-contract`, `oauth-service`; another
  project's eslint ran at the same time): 199 passed when rerun alone.
- `make check` at 44e7bf12: exit 0; backend 4357, frontend 2052, landing 103, shared 171,
  documentation 41, scripts 246 passed; lint 0 errors (3 existing playwright warnings).
- Negative controls in `layering.spec.ts` ("core boundary"): direct import, `import type`,
  re-export, chain through `config/`, `vi.mock` in an unlisted spec, new link of a listed spec.
- Code links: an added `blob/main/packages/backend/src/app/nope.ts` link fails
  `pnpm --filter documentation test` (1 fail, file:line reported); removed again.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path by hand on the dev backend of this tree (reloaded on the step A code): demo user
  `POST auth/login` 200 success, `GET notifications` 200, WebSocket open
  (`connection_established`, `connection_ready`), a malformed envelope and an invalid
  `support_open_chat` payload both answered `validation_failed` by the moved validator.
- Profile `base` made from 44e7bf12 (`make new-project PROFILE=base`): `make check` exit 0; backend
  3688 passed / 13 skipped, frontend 1518 / 3 skipped, documentation 40 passed / 1 skipped (the
  code-link check: "generated project: the links lead into the template and are checked there").
- `make test-pg` / `make test-redis`: not run (no DB or Redis code changed).
