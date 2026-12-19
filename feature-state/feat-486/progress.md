# feat-486: Every state-changing authenticated route declares csrf_guard

## State

Started on `fix/feat-486-csrf-route-rule` from `origin/dev`.

## Context

Plan `docs/quality/code-quality-gaps.md`, section "P0. Mutation testing": every SURVIVED mutant
becomes a task with a mechanism that stops it. `route-csrf-avatar` (feat-479) survived: removing
`csrf_guard` from `POST /avatar` and `DELETE /avatar` passed every check, because
`route-access.spec.ts` checked CSRF only for lists of `/notifications` and `/account/` routes.
Owner decision: `session_web` / `csrf_guard` stay explicit per route group (no global wiring).

## Baseline

## Evidence of Completion

## Notes for Next Session
