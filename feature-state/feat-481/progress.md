# feat-481: Env validation semantics

## State

Started on `chore/feat-481-env-validation` from `origin/dev` (92f1ee9c). Owner: claude.

## Context

Plan `docs/quality/code-quality-gaps.md`, section "P1. Валідація конфігурації": every env
variable declares its empty-value semantics (default, disable, error); env-reader accumulates
errors; `validate-runtime-config` reports all groups and modules at once; groups are checked for
completeness when activated; module variables only when the module is in the profile.

## Notes for Next Session

- Baseline `./init.sh` pending.
