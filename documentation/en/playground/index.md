---
sidebar:
    group: packages
    order: 30
---

# API Playground

API Playground is a Vue application for developers and QA: it loads the core route map (`GET /<prefix>/doc/routes`) and lets you call HTTP and WebSocket routes by hand. It is a tool for local development only.

The playground lives in its own repository: [Blazheiko/api-playground](https://github.com/Blazheiko/api-playground). Its README is the full guide: settings, CSRF, common problems, deployment. This monorepo has no playground package.

## Running the core for the playground

The playground reads the route map, so the backend has to run with `DOC_PAGE=true`:

```bash
make dev-doc-routes   # pnpm dev:doc-routes = DOC_PAGE=true pnpm --filter backend dev
```

`DOC_PAGE=true` works only with an explicit `APP_ENV` of `local`, `development` or `dev`. To also pass the CSRF origin check for `POST` requests from the playground (`http://localhost:5174`), the playground README gives this command; shell variables take precedence over `packages/backend/.env`:

```bash
APP_ENV=local DOC_PAGE=true CSRF_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174 make dev-backend
```

The playground itself is started in its repository: `pnpm install && pnpm dev`, at `http://localhost:5174`. Main settings:

| Variable               | Value                                                                                                                       |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `VITE_BACKEND_ORIGIN`  | backend origin, the Vite proxy target; default `http://localhost:3000`                                                      |
| `VITE_API_PATH_PREFIX` | must equal the core `API_PATH_PREFIX`                                                                                       |
| `VITE_API_BASE_URL`    | leave empty: `/doc/routes` sets no CORS headers and loads only through the same-origin proxy (the playground's Vite server) |

## Route map

The map is served by the core route `GET /<prefix>/doc/routes`. When it is registered is described in [Routing → When the route exists](/en/backend/routing#when-the-route-exists); the response format and its version are in [Routing → Response format (version 1)](/en/backend/routing#response-format-version-1).

## Compatibility

The playground works with the vibe-template core from commit [`c0e6078c`](https://github.com/Blazheiko/vibe-template/commit/c0e6078c) on. It used to be part of this repository as the `api-playground` workspace package.

::: danger Security
`DOC_PAGE=true` in a production-like environment stops the backend from starting. `/doc/routes` exposes the full API map: URLs, middleware, validation schemas and rate limits. See [Security](/en/backend/security) and [Routing](/en/backend/routing).
:::
