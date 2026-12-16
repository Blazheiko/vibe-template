# feat-460: stabilise two flaky backend tests

## State: in progress (1 of 2 fixed)

### email-queue.pg.test.ts `skipped_stale` — fixed
Cause: `makeAllDue()` before the worker pass for request #2 also undid `postpone` of mail job #1.
`claim` orders by `run_at`, and `makeAllDue` sets `run_at` with `clock_timestamp()` per row, so the
order of request #2 and mail #1 was the heap scan order. Mail #1 first = mailed while token #1 was
still pending (`sent` length 2). Fix: `makeDue('auth.password-reset-request')`, and assert the pass
claimed exactly 1 job.
Not reproduced before the fix (30 runs, no load), so the cause is from reading the code.
After the fix: 50 runs under 12 busy loops, 0 failures.

### upload-limits.transport.spec.ts "20 parallel" — cause not found
Not reproduced: 15 runs next to 6 busy loops, 40 repeats next to 14 busy loops (x2),
3 x 40 repeats next to a full backend `vitest run`. The 400 is uWS's own parser answer (no
Content-Length); it should come only for bytes after a refused request, never before the 413/429.

## Notes for Next Session
- Remaining: find the 400 source (port reuse between workers via getFreePort? chunk framing after
  `drain`?), then the full evidence: `make check`, `make test-pg` summary line.
