# feat-494 — WebSocket URL follows isProductionLike

Goal: `wsUrlOf` (packages/backend/src/config/ws-url.ts) picks `wss` from `isProductionLike` (config/app.ts), the
same mode CSP reads, instead of the raw `APP_ENV`. APP_ENV=staging + APP_IS_PRODUCTION=true → wss.

Plan:
1. Spec `src/config/ws-url.spec.ts` first (red on current code), then the fix.
2. Docs: configuration.md (~54, 62–64), deployment.md (~148), both locales.

Notes:
- Spec red before the fix: 2 failed / 5 passed (`wsUrlOf` production-like → wss; staging + APP_IS_PRODUCTION=true → wss).
- `WsUrlConfig.env` → `isProductionLike`; the only callers are `appWsUrl` (passes the app config) and, through it,
  `app/realtime/get-ws-url-service.ts` and `config/csp.ts`; no other caller of `wsUrlOf`. The CSP error label
  for the derived WS origin now names `DOMAIN / API_PATH_PREFIX` instead of `APP_ENV`.
- Audit lead re-verified: configuration.md said no consumer reads the raw APP_ENV, but four do (secureCookies,
  internal error details in vendor/start/server.ts, DOC_PAGE policy, Sentry environment default); the list now names
  all four. deployment.md said cookies, CSP and WS read APP_ENV: CSP and WS read isProductionLike, cookies read
  `isProductionLike || APP_ENV !== 'local'`.
- Checks: `vitest run src/config` 28 files / 389 tests passed; backend typecheck clean; eslint on changed files clean;
  prettier clean; docs:build + docs:verify passed. make check: coordinator.
