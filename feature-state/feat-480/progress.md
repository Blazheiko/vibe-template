# feat-480: Optimistic locking in gen:resource and gen:screen

## State

In progress on `feat/feat-480-optimistic-locking-generators`.

## Context

Plan `docs/quality/code-quality-gaps.md`, section "P0. Lost update у `gen:resource` і
`gen:screen`": generated tables get a `revision` counter; contracts carry it; generated
`update()` / `delete()` write with id + owner + revision and bump it in the same statement; 409
with a dedicated stale-record `ErrorReason` versus 404 for a missing or foreign row; `gen:screen`
sends the revision and shows the reload message only for that reason, keeping the input.

## Baseline

`origin/dev` @ `c307251a`.

## Evidence of Completion

(pending)
