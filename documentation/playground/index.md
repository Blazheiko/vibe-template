---
sidebar:
    group: packages
    order: 30
---

# API Playground

API Playground — Vue-застосунок для розробників і QA: він завантажує карту маршрутів ядра (`GET /<prefix>/doc/routes`) і дає змогу вручну викликати HTTP- та WebSocket-маршрути. Це інструмент лише для локальної розробки.

Playground живе в окремому репозиторії: [Blazheiko/api-playground](https://github.com/Blazheiko/api-playground). Його README — повний посібник: налаштування, CSRF, типові проблеми, розгортання. У цьому монорепозиторії пакета playground немає.

## Запуск ядра для playground

Playground читає карту маршрутів, тому бекенд треба запустити з `DOC_PAGE=true`:

```bash
make dev-doc-routes   # pnpm dev:doc-routes = DOC_PAGE=true pnpm --filter backend dev
```

`DOC_PAGE=true` працює лише з явним `APP_ENV` `local`, `development` або `dev`. Щоб також пройти CSRF-перевірку origin для `POST` з playground (`http://localhost:5174`), README playground дає таку команду; змінні shell мають перевагу над `packages/backend/.env`:

```bash
APP_ENV=local DOC_PAGE=true CSRF_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174 make dev-backend
```

Сам playground запускається в його репозиторії: `pnpm install && pnpm dev`, адреса `http://localhost:5174`. Основні налаштування:

| Змінна                 | Значення                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `VITE_BACKEND_ORIGIN`  | origin бекенду, ціль Vite proxy; за замовчуванням `http://localhost:3000`                                                            |
| `VITE_API_PATH_PREFIX` | має дорівнювати `API_PATH_PREFIX` ядра                                                                                               |
| `VITE_API_BASE_URL`    | лишіть порожнім: `/doc/routes` не ставить CORS-заголовків і завантажується лише через same-origin proxy (Vite dev server playground) |

## Карта маршрутів

Карту віддає маршрут ядра `GET /<prefix>/doc/routes`. Коли він зареєстрований, описано в [Маршрутизація → Коли маршрут є](/backend/routing#коли-маршрут-є), формат відповіді та його версія — у [Маршрутизація → Формат відповіді (версія 1)](/backend/routing#формат-відповіді-версія-1).

## Сумісність

Playground працює з ядром vibe-template від коміту [`c0e6078c`](https://github.com/Blazheiko/vibe-template/commit/c0e6078c) і новіших. До цього репозиторію він входив як workspace-пакет `api-playground`.

::: danger Безпека
`DOC_PAGE=true` у production-like середовищі зупиняє старт бекенду. `/doc/routes` розкриває повну карту API: URL, middleware, схеми валідації та rate limits. Див. [Безпека](/backend/security) і [Маршрутизація](/backend/routing).
:::
