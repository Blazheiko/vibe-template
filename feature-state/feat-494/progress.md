# feat-494 — WebSocket URL follows isProductionLike

Goal: `wsUrlOf` (packages/backend/src/config/ws-url.ts) picks `wss` from `isProductionLike` (config/app.ts), the
same mode CSP reads, instead of the raw `APP_ENV`. APP_ENV=staging + APP_IS_PRODUCTION=true → wss.

Plan:
1. Spec `src/config/ws-url.spec.ts` first (red on current code), then the fix.
2. Docs: configuration.md (~54, 62–64), deployment.md (~148), both locales.

Notes:
