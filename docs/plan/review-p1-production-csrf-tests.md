# Рев'ю P1: production-режим, CSRF для cookie-сесій, звіт про виконані й пропущені тести

**Статус:** план (2026-12-16); фічі `feat-457…459` зареєстровані як `not-started`. Порядок:
**459 → 457 → 458**. Шляхи й кількості — на момент написання, шукати за змістом.

## Проблеми

1. **Production-режим має кілька джерел правди.** `config/app.ts` рахує `isProductionLike`
   (`APP_IS_PRODUCTION`, інакше `APP_ENV`/`NODE_ENV` = `production`/`prod`), а
   `vendor/utils/logger.ts` перевіряє сирий `appConfig.env`, і `doc-routes-policy` теж читає
   `appConfig.env`. `docker-compose.yml` навмисно ставить `NODE_ENV=production` разом з
   `APP_ENV=local` та `APP_IS_PRODUCTION=false`, тож суперечливі комбінації не виявляються.
2. **CSRF.** Захист увімкнений за замовчуванням, але `CSRF_ENFORCE=false` і
   `CSRF_STRICT_ORIGIN=false` у production-like режимі лише попереджають; немає перевірки, що
   кожна група зі `session_web` має `csrf_guard`. Глобальне підключення middleware скасоване
   рішенням власника (явні списки по групах) і не пропонується.
3. **Пропущені тести невидимі.** `make test-pg` / `make test-redis` без `PG_TEST_URL` /
   `REDIS_TEST_URL` пропускають усі набори, а вивід зелений; лічильники executed/skipped, яких
   вимагає `AGENTS.md`, збираються вручну.

## feat-459: звіт про виконані й пропущені тести

1. `scripts/test-summary.mjs` запускає vitest із JSON-репортером і друкує рядок
   `executed N, skipped M, failed K` та причину пропуску (`PG_TEST_URL not set`).
2. `make test-pg` / `make test-redis` йдуть через нього. Нуль виконаних без змінної середовища
   дає помітне «SKIPPED, not verified»; код виходу 0, щоб не ламати `make check`.
3. `REQUIRE=1` перетворює такий пропуск на код 1; його виставляють jobs `pg-tests` і
   `redis-tests` у release-CI.
4. Тест скрипта на фікстурі JSON-звіту (підсумок і код виходу); `docs/agents/workflow.md` і
   `AGENTS.md` («Done») посилаються на цей рядок.

## feat-457: єдине визначення production-режиму (після 459)

1. Єдине джерело: `isProductionLike` і `runtimeEnvName` у `config/app.ts`.
2. Прибрати читання сирого `appConfig.env` (`logger.ts`, `doc-routes-policy`, повідомлення в
   `validate-runtime-config`); у `vendor/` значення передається параметром (core boundary).
3. Старт відхиляє суперечливі комбінації (напр. `APP_ENV=production` з
   `APP_IS_PRODUCTION=false`), крім явно дозволеного локального запуску production-збірки
   (`docker-compose.yml`, `scripts/prod-local.sh`).
4. Тест-матриця `APP_ENV × NODE_ENV × APP_IS_PRODUCTION` → `isProductionLike`, логер, CSP,
   doc-routes.
5. `documentation/backend/` (env-змінні, uk + en) і `.env.example`; перевірка
   `make test-redis` (CSRF-bootstrap) з лічильниками.

## feat-458: політика CSRF для cookie-сесій (після 457)

1. У production-like режимі `CSRF_ENFORCE=false` і `CSRF_STRICT_ORIGIN=false` дають
   `configError`; виняток лише з явним `CSRF_ALLOW_INSECURE=true` (warn у лозі). Поза
   production-like лишається попередження.
2. `web-and-api-routes.spec.ts`: кожна група зі `session_web` має `csrf_guard`; винятки лише зі
   списку з причиною (напр. OAuth-callback).
3. Тест по таблиці маршрутів: GET/HEAD у групах із cookie-сесією не змінюють стан.
4. Зафіксувати тестом поточний `SameSite` session-cookie; поведінку не змінювати.
5. Сторінка про web/API-маршрути й CSRF у `documentation/backend/` (uk + en);
   `make test-pg` з лічильниками.
