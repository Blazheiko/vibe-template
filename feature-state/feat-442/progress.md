# feat-442: middleware maps passed to the handlers instead of a singleton

Status: in progress.

## Goal

Replace the process-wide middleware-maps singleton (`middleware-maps.ts`) with explicit passing
from `initServer` to the HTTP and WS executors, like `wsRoutesByUrl`.

## Progress

- [ ] Registry row and progress file
- [ ] Core: maps passed through `configureHttp` / `configureWebsockets` to the executor
- [ ] Specs updated
- [ ] Documentation (uk + en)

## Notes for Next Session

None yet.
