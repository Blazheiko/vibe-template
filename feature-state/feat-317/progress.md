# feat-317 — Vue: check unknown components and directives in templates

Spec: `docs/plan/typescript-hardening-spec.md` (stage 5).

## State

Done, ready for review.

## Changes

- `vueCompilerOptions` in `tsconfig.app.json` of frontend, landing and api-playground:
  `checkUnknownComponents: true`, `checkUnknownDirectives: true`. 0 diagnostics in all three.

## Deviation from the spec

- `checkUnknownEvents` is **not** enabled. On vue-tsc 3.3.14 it reported nothing for an
  unknown listener in three probes (a component with declared `emits`, the same component with
  `inheritAttrs: false`, a native `<button>`), with or without the option: while
  `checkUnknownProps` is off, such a listener passes as a fallthrough attribute. The "0
  diagnostics" of the trial run in the analysis was therefore vacuous for events; enabling it
  would have suggested a check that does not happen. It belongs with `checkUnknownProps` /
  `strictTemplates`, which the spec leaves out of scope.

## Evidence of Completion

- Mutation checks: `<NoSuchWidget />` and `v-no-such-directive` in a template fail
  `vue-tsc --build` in frontend (TS2339 `NoSuchWidget` on `{}`, `vNoSuchDirective` on
  `GlobalDirectives`), landing and api-playground (2 errors each); none without the options.
- `vue-tsc --build --force`: 0 errors in frontend, landing, api-playground.
- After merging main (feat-316 in): `make check` green (frontend 1862, backend 4076, landing
  103, api-playground 115).
