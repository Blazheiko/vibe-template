# feat-377 progress

`upload-limits.transport.spec.ts` ("20 parallel 50 MiB uploads") fails under machine load with a
400 where 413/429 was expected. Branch `fix/feat-377-upload-limits-flake` (solo mode).

## Current state

Blocked: the root cause is not established. The failure was not reproduced in this session (0 of
109 runs, 69 of them instrumented); the evidence below narrows it down. The branch carries only a
diagnostic: the failing assertion now prints the raw bytes the client received, so the next
occurrence says who sent the 400.

## What the failure is

- 7 failing `make check` logs on this machine (12-04 to 12-08, several worktrees), all
  `expected [ …(2) ] to include 'HTTP/1.1 400 Bad Request'` in the 20-parallel case.
- In the spec's own server log, those runs have 14–19 refusals (413 or 429) for the 20 uploads
  instead of 20: 1–6 uploads ended without a refusal of ours. 105 of 116 logged runs have 20;
  4 passing runs have 17–19 (the lost upload saw a reset there, which the test accepts).
- Lost uploads correlate with a loaded machine: backend suite 55–140 s in those runs against
  36–55 s in normal ones.
- Nothing in our code answers 400 on this path without logging it (`classifyError` logs every
  refusal; an aborted request is silent). uWebSockets.js v20.72.0 writes its own
  `400 Bad Request` (HTML page, `Connection: close`, no Content-Length) only from a parser error
  (`HttpContext.h`, the `FULLPTR` branch), then closes: that fits "no log, the client reads 400
  or a reset".

## Excluded

- uWS chunked parser at read boundaries: a raw uWS server fed the test's exact head and 256 KiB
  chunks split at every head offset and at random points near chunk boundaries (2 973 requests,
  20 at a time) answered 200 with the full body every time.
- Port theft through `SO_REUSEPORT` (uSockets sets it on every non-zero port): a later uWS on the
  same 127.0.0.1 port does take all new connections, but a probe cannot get a port a listener
  holds, TCP ephemeral ports here are sequential (`net.inet.tcp.randomize_ports: 0`), and a
  wildcard listener on the same port loses to the specific 127.0.0.1 one.
- A listener on the client's ephemeral port, listen-queue overflow, socket timeouts, machine
  sleep (checked against `pmset -g log`), rate limits (never hit: routed=20 every run).

## Reproduction attempts (all under the shared lock, before any change)

| setup                                               | runs           | failed | uploads without our refusal |
| --------------------------------------------------- | -------------- | ------ | --------------------------- |
| spec alone, 10 CPU-bound node loops                 | 18 (diag copy) | 0      | 0                           |
| spec alone while 2 full backend suites loop         | 40             | 0      | not instrumented            |
| full backend suite + frontend tests looping         | 12 + 3         | 0      | 0                           |
| `make test` (all packages, as make check runs them) | 20             | 0      | 0                           |
| `make test` + a second full backend suite at once   | 16             | 0      | 0                           |

Instrumented = the spec counted requests reaching the route (`checkGlobalRateLimit`) and the
statuses through `classifyError`, and dumped the raw answer of any client outside 413/429.
The instrumentation patch is not committed. Three concurrent backend suites hung (stopped).

## Files changed

- `packages/backend/src/test-support/raw-http.ts`: `StreamResult.head`, the first 512 bytes the
  client received.
- `packages/backend/src/vendor/start/upload-limits.transport.spec.ts`: the 20-parallel status
  assertion carries `head` as its message.

## Notes for Next Session

- When the test fails again, the message shows the raw answer: uWS's HTML page
  (`<h1>Bad Request</h1>…uWebSockets`) means a parser error on our server, a JSON body means our
  code, anything else another process.
- The heavier the machine (several make checks, eslint, Playwright at once), the likelier it is;
  a reproduction needs that kind of load, not CPU alone.

## Evidence of Completion

Not complete. The diagnostic change: `make check` clean (backend 282 files / 4209 tests,
frontend 142 / 2020, landing 6 / 103, api-playground 12 / 129). No server code changed, so no
`make test-pg` / `make test-redis` run.
