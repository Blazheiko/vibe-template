# API Playground

Developer-only Vue app that loads the backend route map (`/api/doc/routes`) and lets you call HTTP and WebSocket routes by hand. Not meant for production.

```bash
make dev-playground           # from the repo root: shared + backend (DOC_PAGE=true) + playground
# or only the playground, with a backend started with the route map on:
#   APP_ENV=local DOC_PAGE=true make dev-backend
pnpm --filter api-playground dev
```

Open `http://localhost:5174`. The Vite dev server proxies one key, `/<prefix>` (the backend `API_PATH_PREFIX`, default `api`), to the backend `HOST`:`PORT` (default `127.0.0.1:3000`) — all three read from the shell, else `packages/backend/.env`, so the playground needs no prefix or port of its own — with `ws: true`, which covers HTTP and the WS endpoint `/<prefix>/websocket`; `VITE_API_BASE_URL` overrides the base URL.

Full description — stack, route loading, UI, settings, WebSocket, troubleshooting, limitations: **[documentation/playground](https://blazheiko.github.io/vibe-template/playground/)**.

Internal notes (ideas, not current behaviour): [`docs/ROADMAP.md`](./docs/ROADMAP.md), [`docs/UI-UX-ANALYSIS.md`](./docs/UI-UX-ANALYSIS.md).
