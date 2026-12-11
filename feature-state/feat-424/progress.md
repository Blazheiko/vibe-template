# feat-424 progress

## State

In progress. Step B of [the api-playground extraction plan](../../docs/plan/api-playground-extraction.md). Code goes to `github.com/Blazheiko/api-playground` (local checkout `/Users/aleksandrblazheiko/Vue/api-playground`), on a branch from `origin/main` in a separate worktree; the main checkout and its uncommitted `TestForm.vue` change are not touched.

Source: `packages/api-playground` at vibe-template `dev` @ `c0e6078ccc0e7dce6c6394a04f8828f86937aa7b` (merge of feat-423, PR #1247).

## Decisions

- 2026-12-11, owner: the uncommitted `TestForm.vue` change in the external checkout (average = total time / requests, sub-ms display) is not ported; it stays in that working tree.

## Work

External repository `Blazheiko/api-playground`, branch `import/vibe-template` (worktree `/Users/aleksandrblazheiko/Vue/api-playground-import`), PR https://github.com/Blazheiko/api-playground/pull/1, head `fcb896a2ee73a9bb670267780264c1336aa8a62d`:

1. `181198b` import from vibe-template @ `c0e6078c…` (one commit).
2. `e7507f6` detach: `utils/json`, `utils/api-prefix`, `utils/ws-client` copies with Vitest tests; `vite.config.ts` on `VITE_BACKEND_ORIGIN` / `VITE_API_PATH_PREFIX` (dev and preview); `eslint-rules/no-json-parse-cast` + `node:test`; no `shared`, no `../../`; pnpm 9, `.nvmrc`, own eslint / `@vitest/eslint-plugin` / prettier / typescript-eslint, the core's TS 6 and security overrides.
3. `8ba026f` RoutesDoc v1 client: recursive guard with the path of the first bad field; 404 / HTML / version / structure / prefix-warning messages; fixture copy + tests; no empty-catalogue fallback.
4. `e4f1327`, `d4460fe` WS address from the effective `baseUrl` (empty or the page origin → proxy; another origin → direct); token in its own field.
5. `0e2db2f` README; `06adb76` CI (`pnpm check`); last commit: the HTML message names the core's own SPA too.

## Evidence of Completion

- External: after `rm -rf node_modules && pnpm install --frozen-lockfile`, `pnpm check` exit 0 (format, vue-tsc, ESLint, Vitest 180 passed, eslint-rules 14 passed, build).
- By hand against the core at `c0e6078c`, started with the README command (`APP_ENV=local DOC_PAGE=true CSRF_ALLOWED_ORIGINS=… make dev-backend`, `SERVE_STATIC=false` for the 404 cases):
    - map loads (40 groups, 98 routes);
    - CSRF: `main/init` → `csrfToken`; `POST auth/register/email` without it → `403 csrf_invalid` / `token_mismatch`, with it → success; foreign origin via the proxy → `origin_mismatch`;
    - WS: dialog prefilled `ws://localhost:5174/api/websocket` (core sent `ws://127.0.0.1:3000/api/websocket`); actual socket URL the same, connected, broadcast received, `support_open_chat` → 200;
    - load test `GET ping` 3 threads × 5: 15/0;
    - wrong `VITE_API_PATH_PREFIX` → 404 message with both causes; core `DOC_PAGE=false` → same; with the core's `SERVE_STATIC=true` a wrong prefix gets the core SPA → HTML message;
    - proxy bypass: bundle for `other`, `vite preview` proxying `api` → `index.html` 200 → HTML message;
    - `internal/v1` in core and playground: map, `main/init`, WS through the proxy, actual WS URL `ws://localhost:5174/internal/v1/websocket`, `support_open_chat` → 200.
- Defects found by hand and fixed: a saved base URL equal to the page origin sent the WS around the proxy; an HTML answer may come from the core's own SPA.
- Not covered: no public dev server, so the proxy access restriction was not exercised.
- Pending for the plan's acceptance: the verified `main` SHA of the external repository (after PR #1 is merged) and CI run of PR #1.
