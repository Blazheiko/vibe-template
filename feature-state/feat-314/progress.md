# feat-314 — TS: harden the HTTP/WS contract registry

Spec: `docs/plan/typescript-hardening-spec.md` (stage 2).

## State

Done, ready for review.

## Changes

- `contract-registry.ts`: `Same` stays structural (mutual assignability) and returns `false`
  when either side is `any` (`IsAny`). `AssertEqual` was not used: it compares identity and
  refuses structurally equal pairs (an intersection against the flat object, readonly against
  mutable), which the new positive checks pin.
- HTTP `defineRoute` refuses a WS contract: a `ContractMismatch` at compile time and
  `Route contract <key> is a WS contract: declare it with defineWsRoute` at start.
- WS `defineWsRoute` handler wrapped in `NoInfer`, for parity with HTTP. A mutation check
  (NoInfer replaced by an identity alias) showed the handler is already in non-inferable
  positions, so the "handler for another payload" check passes either way; NoInfer is
  defensive, the test guards the behaviour.
- `define-route.spec.ts`: negative compile checks for `any` in a body schema, in a response
  schema and in the contract's body and response; a WS contract in `defineRoute`; a WS handler
  with a wrong reply and with another payload; positive checks for structurally equal types;
  a runtime test of the new start-up refusal.
- `documentation/backend/routing.md` (uk, en): the `any` rule and the WS-contract refusal.
  Public API unchanged, so the adding-a-feature tutorial and the backend-feature skill need no
  change.

## Evidence of Completion

- Red first: before the change, `tsc` reported 4 unused `@ts-expect-error` (three `any` cases,
  the WS contract in `defineRoute`) and the runtime refusal test failed.
- After: `tsc --noEmit` on backend clean (every real route still compiles);
  `vitest run src/app/routing/` 39 passed.
- After merging main (feat-313 flags on): `make check` green locally (backend 4002, frontend
  1859, landing 103, api-playground 115 tests); `pnpm docs:build && pnpm docs:verify` passed.
