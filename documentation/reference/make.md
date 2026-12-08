---
sidebar:
    group: reference
    order: 10
---

# Команди make

[`Makefile`](https://github.com/Blazheiko/vibe-template/blob/main/Makefile) у корені репозиторію — єдина точка входу для операцій розробника. Не треба пам'ятати, яка команда живе в кореневому `package.json`, яка в пакеті (`pnpm --filter backend …`), а яка в `docker compose`: усе запускається як `make <ціль>` з кореня.

`make` без аргументів (або `make help`) виводить усі цілі з описами, згрупованими за розділами.

::: tip Без make
`make` не обов'язковий. Кожна ціль лише викликає pnpm-скрипт, тож усе, зокрема запуск застосунку, можна зробити через `pnpm` напряму: `make dev` — це `pnpm dev`, `make db-migrate` — `pnpm --filter backend db:migrate`, `make app-up` — `pnpm app:up`. Відповідний скрипт для кожної цілі вказано в таблицях нижче, а `make -n <ціль>` друкує команду без запуску. Повний перелік: [Скрипти](/reference/scripts).
:::

## Як це влаштовано

- **Makefile тільки делегує.** Кожна ціль викликає pnpm-скрипт або файл зі [`scripts/`](https://github.com/Blazheiko/vibe-template/tree/main/scripts). Логіки в самому Makefile немає, тому `pnpm <script>` працює так само. Повний перелік скриптів: [Скрипти](/reference/scripts).
- **Опис обов'язковий.** Ціль потрапляє в `make help`, якщо її рядок закінчується на `## опис`; рядок `##@ Назва` відкриває групу.
- **Перевірка шару.** [`scripts/verify-makefile.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/verify-makefile.mjs) (`make verify-makefile`, входить у `make check`) падає, якщо в цілі немає опису, ціль відсутня в `.PHONY`, рецепт викликає pnpm-скрипт, якого немає в потрібному `package.json`, або файл зі `scripts/`, якого не існує.
- **GNU Make 3.81.** Саме ця версія стоїть на macOS, тому Makefile не використовує `.ONESHELL` і grouped targets. Рецепти відступаються табами, це зафіксовано в [`.editorconfig`](https://github.com/Blazheiko/vibe-template/blob/main/.editorconfig).

## Параметри

| Змінна | Для чого                                              | Приклад                           |
| ------ | ----------------------------------------------------- | --------------------------------- |
| `PKG`  | `make test` для одного пакета (`pnpm --filter <PKG>`) | `make test PKG=backend`           |
| `ARGS` | додаткові аргументи, які передаються скрипту без змін | `make db-seed ARGS=--demo`        |
| `PNPM` | інша команда замість `pnpm`, якщо потрібно            | `make check PNPM="corepack pnpm"` |

`ARGS` підтримують цілі, яким це має сенс: `install`, `prod-local`, `test`, `test-e2e`, `test-pg`, `test-redis`, `services-up`, `db-generate`, `gen-resource`, `db-seed`, `user-role`, `app-build`. Наприклад, `make test-e2e ARGS="--project=chromium"` або `make app-build ARGS=--no-cache`.

## Старт

| Ціль           | Що робить                                                                                                                                                                                                                                                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setup`        | перший запуск: `doctor`, `install`, `env`, `build-shared`                                                                                                                                                                                                                                                                     |
| `first-run`    | від чистого клону до запущеного застосунку: `setup`, `services-up`, `db-create`, `db-migrate`, потім `db:seed --demo`; після нього лишається тільки `make dev`                                                                                                                                                                |
| `init`         | старт сесії: `install`, `build-shared`, `check`, `build`. Саме це запускає `./init.sh`                                                                                                                                                                                                                                        |
| `doctor`       | [`scripts/doctor.sh`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/doctor.sh): Node `^` версії з `.nvmrc` і pnpm `>=9` обов'язкові (інакше код 1); відсутній Docker, `.env` або зайнятий порт — попередження (див. нижче)                                                                                     |
| `install`      | `pnpm install`                                                                                                                                                                                                                                                                                                                |
| `env`          | [`scripts/env-init.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/env-init.mjs): лише якщо `packages/backend/.env` ще немає, створює його з `.env.example` з новими `APP_KEY`, `MFA_ENCRYPTION_KEYS` і демо-акаунтами (випадкові паролі, друкуються один раз). Решта налаштувань: `.env.optional.example` |
| `build-shared` | `pnpm build:shared`: збірки, bundle graph і Docker читають `dist` (typecheck і lint збирають його самі, тести читають `src`)                                                                                                                                                                                                  |

Після `make env` файл `packages/backend/.env` готовий до локального запуску; що означають значення, описано в [Швидкому старті](/guide/getting-started#_2-фаил-env-для-backend).

## Розробка

| Ціль             | pnpm-скрипт       | Що робить                                                                                                                                                           |
| ---------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev`            | `dev`             | збирає `shared` і `backend`, запускає dev-сервери backend, frontend і лендінгу                                                                                      |
| `dev-backend`    | `dev:backend`     | тільки backend                                                                                                                                                      |
| `dev-frontend`   | `dev:frontend`    | тільки frontend                                                                                                                                                     |
| `dev-landing`    | `dev:landing`     | тільки [лендінг](/landing/) на `http://localhost:5175`                                                                                                              |
| `dev-playground` | `dev:manual_test` | backend і API Playground                                                                                                                                            |
| `prod-local`     | `prod:local`      | production-подібний запуск: backend віддає зібраний SPA, лендінг — на `vite preview` (`:4174`)                                                                      |
| `prod-smoke`     | `prod:smoke`      | `docker-compose-prod.yml` локально в production-режимі за Caddy з TLS: лендінг, `/api/ready`, реєстрація і вхід ([Деплой через Dokploy](/guide/deployment-dokploy)) |
| `start`          | `start`           | запуск зібраного backend                                                                                                                                            |

## Якість

`make check` — те саме, що крок перевірки в job `quality` у [`ci.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/ci.yml): `make check` — це `check-static` і `test`. CI після `pnpm install --frozen-lockfile` викликає `make check-static`, а юніт-тести запускає один раз окремими кроками: backend, frontend і shared з покриттям, решту через `pnpm test:rest` (feat-349). Тож зелений `make check` локально означає зелений `quality` у CI, крім порогів покриття.

| Ціль                      | Що робить                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `check`                   | `check-static`, потім `test`; зупиняється на першій помилці                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `check-static`            | по черзі `build-shared`, `verify-makefile`, `verify-compose`, `format-check`, `typecheck`, `lint`, `check-bundle-graph`, `check-cold-start`, `check-migration-drift`: `make check` без юніт-тестів. Його викликає CI, а тести запускає окремо з покриттям                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `check-fast`              | [`scripts/check-fast.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/check-fast.mjs), швидкий цикл: для файлів, змінених від бази (закомічені, staged, незакомічені, нові й видалені; база — `BASE=<ref>`, інакше `origin/dev`, інакше гілка за замовчуванням remote, а без жодної команда зупиняється й просить `BASE`), запускає Prettier і ESLint на цих файлах, typecheck і тести змінених пакетів (видалений файл зараховується своєму пакету; зміна `shared` збирає його й перевіряє всі пакети, що його імпортують; зміна кореневого `package.json`, lockfile, кореневого `tsconfig` чи `.nvmrc` перевіряє всі пакети), повний lint чи перевірку форматування, коли змінився конфіг ESLint чи Prettier, а також `verify-makefile`, `verify-compose`, дрейф міграцій і тести скриптів, коли змінилися їхні входи. Без збірки фронтенду (граф бандла, холодний старт) і документації: перед PR обов'язковий `make check`. `ARGS=--dry-run` друкує план |
| `verify-makefile`         | перевіряє сам Makefile (див. вище)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `verify-compose`          | [`scripts/verify-compose.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/verify-compose.mjs): `docker compose config` дає `app` і `migrate` той самий `API_PATH_PREFIX`, що й `docker-build.sh` (shell → `packages/backend/.env` → `api`), а healthcheck питає `/<префікс>/ready`; сервіс `landing` опубліковано на `127.0.0.1:LANDING_PORT` з healthcheck `/healthz`; `docker-compose-prod.yml` з `.env.prod.example` відповідає [плану деплою](/guide/deployment-dokploy#перевірка-без-сервера) (правила в `verify-compose-prod.mjs`, тести — `verify-compose-prod.test.mjs`); без `docker compose` пропускається                                                                                                                                                                                                                                                                                                                                         |
| `typecheck`               | `pnpm typecheck`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `lint` / `lint-fix`       | `pnpm lint` / `pnpm lint:fix`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `check-bundle-graph`      | `pnpm check:bundle-graph`: збирає production-бандл фронтенду й за графом модулів перевіряє, що в ньому немає схем валідації й ArkType ([check-bundle-graph.mjs](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/scripts/check-bundle-graph.mjs), ADR 0005)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `check-cold-start`        | `pnpm check:cold-start`: збирає production-бандл фронтенду в пам'яті й перевіряє, що gzip-розмір JS і CSS для холодного відкриття `/login` (найважча з локалей `en`/`uk`/`pl`) не перевищує бюджету ([check-cold-start-budget.mjs](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/scripts/check-cold-start-budget.mjs))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `check-migration-drift`   | `pnpm check:migration-drift`: запускає `drizzle-kit generate` на тимчасовій копії міграцій і падає, якщо `schema.ts` розходиться зі знімками; БД не потрібна ([check-migration-drift.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/check-migration-drift.ts), [Тестування](/backend/testing#схема-і-міграціі))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `format` / `format-check` | `pnpm format` / `pnpm format:check`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## Тести

| Ціль               | pnpm-скрипт                                  | Примітка                                        |
| ------------------ | -------------------------------------------- | ----------------------------------------------- |
| `test`             | `test` (або `--filter <PKG> test`)           | unit-тести всіх пакетів чи одного               |
| `test-e2e`         | `--filter frontend test:e2e`                 | Playwright                                      |
| `test-e2e-landing` | `build:landing`, `--filter landing test:e2e` | збирає лендінг і запускає його Playwright smoke |
| `test-pg`          | `--filter backend test:pg`                   | потрібен PostgreSQL: `make services-up`         |
| `test-redis`       | `--filter backend test:redis`                | потрібен Redis: `make services-up`              |
| `coverage`         | `test:coverage` у backend, frontend і shared | як кроки Coverage у CI, перевіряє пороги        |

## Сервіси, база даних і Docker

| Ціль            | pnpm-скрипт             | Що робить                                                                                                                                        |
| --------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `services-up`   | `services:up`           | PostgreSQL, Redis, S3 і Mailpit з `docker-compose.yml`, чекає на healthy; `ARGS="redis s3 mailpit"` — лише вказані                               |
| `services-down` | `services:down`         | зупиняє сервіси й застосунок, дані лишаються у volumes                                                                                           |
| `db-create`     | `backend db:create`     | створює БД і розширення `vector`                                                                                                                 |
| `db-migrate`    | `backend db:migrate`    | застосовує міграції Drizzle                                                                                                                      |
| `db-generate`   | `backend db:generate`   | генерує міграцію зі схеми                                                                                                                        |
| `gen-resource`  | `gen:resource`          | генерує CRUD-фічу записів користувача: `ARGS=<name>`, `ARGS="--remove <name>"` прибирає ще не злиту ([Генератор ресурсу](/backend/gen-resource)) |
| `db-seed`       | `backend db:seed`       | початкові дані; `ARGS=--demo` додає demo-акаунти                                                                                                 |
| `db-studio`     | `backend db:studio`     | Drizzle Studio                                                                                                                                   |
| `user-role`     | `backend user:set-role` | дає користувачу роль: `ARGS="--email <email> --role <role>"` ([Скрипти](/reference/scripts#backend))                                             |
| `app-build`     | `app:build`             | збирає образи `vibe-template:local` і `vibe-template-landing:local`                                                                              |
| `app-up`        | `app:up`                | сервіси, міграції й застосунок у compose                                                                                                         |
| `app-down`      | `app:down`              | зупиняє й видаляє лише контейнери `app`, `migrate` і `landing`, сервіси працюють далі                                                            |
| `app-seed`      | `app:seed`              | seed з demo-акаунтами в compose                                                                                                                  |
| `app-logs`      | `app:logs`              | логи застосунку й лендінгу                                                                                                                       |

Ланцюжок для чистої машини: `make first-run`, потім `make dev` (вручну: `make setup`, `make services-up db-create db-migrate`, `make db-seed ARGS=--demo`, `make dev`). Цілі в одному виклику `make` виконуються по черзі зліва направо. Те саме через pnpm: `pnpm install`, `pnpm build:shared`, `pnpm services:up`, `pnpm --filter backend db:create`, `pnpm --filter backend db:migrate`, `pnpm dev`.

Після перевірки production-образу (`make app-up`) поверніться до розробки так: `make app-down`, потім `make dev`. Контейнер застосунку займає той самий порт 3000, що й `make dev`, а сервіси після `app-down` лишаються запущеними.

### Зайняті порти і свій PostgreSQL

`make doctor` перевіряє (через `lsof`) порти зі `.env`, які потрібні стеку й dev-серверам: `PGSQL_PORT` (5432), `REDIS_PORT` (6379), `S3_HOST_PORT` (8333), `SMTP_PORT` (1025), `MAILPIT_UI_PORT` (8025), `PORT` (3000) і 5173. Порт, який тримає Docker, вважається нормою: сервіс, швидше за все, уже запущено. Якщо порт зайняв інший процес, `doctor` попереджає й називає його, наприклад `port 5432 is taken by postgres (PID 1618)`.

Якщо PostgreSQL з pgvector уже встановлено локально (наприклад, через Homebrew), можна працювати з ним і запускати в Docker лише решту:

```bash
make services-up ARGS="redis s3 mailpit"   # pnpm services:up redis s3 mailpit
```

Інші варіанти: зупинити локальний сервер або задати в `.env` інший `PGSQL_PORT` (наприклад, `5433`) — тоді контейнер слухатиме його, а backend підключатиметься до нової порожньої бази (`make db-create db-migrate`).

## Документація і збірка

| Ціль              | pnpm-скрипт                    | Що робить                                                                                                                                                                  |
| ----------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs-dev`        | `docs:dev`                     | dev-сервер VitePress                                                                                                                                                       |
| `docs-build`      | `docs:build`                   | збірка сайту                                                                                                                                                               |
| `docs-preview`    | `docs:preview`                 | перегляд зібраного сайту                                                                                                                                                   |
| `docs-verify`     | `docs:verify`                  | перевірка збірки: посилання, якорі, ключові сторінки                                                                                                                       |
| `build`           | `build`                        | збірка всіх пакетів                                                                                                                                                        |
| `build-landing`   | `build:landing`                | збірка [лендінгу](/landing/) у `packages/landing/dist`                                                                                                                     |
| `preview-landing` | `preview:landing`              | віддає зібраний лендінг на `http://localhost:4174`                                                                                                                         |
| `pwa-images`      | `frontend generate:pwa-images` | рендерить PNG-іконки, бейдж сповіщень і splash-екрани PWA з їхніх SVG-джерел у `packages/frontend/public/`; запускайте після зміни палітри за замовчуванням і комітьте PNG |
| `clean`           | `clean`                        | видаляє артефакти збірки й `node_modules`                                                                                                                                  |

## Windows

Makefile і частина pnpm-скриптів розраховані на Unix-оболонку (`sh`, `awk`, `cp`, `rm -rf`, `VAR=value команда`, запуск `./scripts/*.sh`), тому в cmd і PowerShell вони не працюють.

| Середовище                   | Статус                | Примітка                                                                                                                                              |
| ---------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WSL2** (наприклад, Ubuntu) | рекомендовано         | працює як Linux; Docker Desktop підключається до WSL2. Тримайте репозиторій у файловій системі WSL (`~/…`), а не в `/mnt/c/…`: так швидше             |
| Git Bash + `make`            | не перевіряється в CI | `sh`, `awk` і `cp` входять у Git for Windows; `make` ставиться окремо (`winget install GnuWin32.Make`, `choco install make` або `scoop install make`) |
| cmd / PowerShell             | не підтримується      | цілі зі shell-синтаксисом (`help`, `doctor`, `env`) і частина pnpm-скриптів (`clean`, `prod:local`, `app:build`) падають                              |

CI запускається тільки на Linux, тому підтримувані середовища — Linux, macOS і WSL2.

## Як додати команду

1. Логіку покладіть у pnpm-скрипт потрібного `package.json` або у файл у `scripts/`.
2. Додайте ціль у відповідну групу Makefile з описом `## …` і впишіть її в `.PHONY`.
3. Запустіть `make verify-makefile` і перевірте, що ціль видно в `make help`.
4. Додайте рядок у таблицю на цій сторінці.
