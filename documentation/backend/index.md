---
sidebar:
    group: backend
    order: 20
    label: Огляд
---

# Огляд бекенду

::: tip Вперше тут?
Ця сторінка — технічний огляд. Якщо ви тільки знайомитеся з шаблоном, почніть з [Як влаштований бекенд](/guide/how-backend-works): там простими словами пояснено шлях запиту і навіщо потрібні шари.
:::

Пакет `backend` ([packages/backend](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend)) — HTTP- та WebSocket-сервер на TypeScript (ES modules), побудований на uWebSockets.js. Точка входу — [src/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/index.ts); у розробці він запускається через `tsx watch`, у продакшені — як `node dist/index.js` (див. [Скрипти](/reference/scripts)).

## Стек

За залежностями з [packages/backend/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json):

| Призначення           | Залежності                                                    |
| --------------------- | ------------------------------------------------------------- |
| HTTP/WebSocket-сервер | `uWebSockets.js` (`v20.72.0` з GitHub)                        |
| БД                    | `drizzle-orm` / `drizzle-kit` `1.0.0-rc.5`, `pg` (PostgreSQL) |
| Валідація             | `@arktype/type`                                               |
| Redis                 | `ioredis`                                                     |
| Моніторинг і логи     | `@sentry/node`, `pino`, `pino-pretty`                         |
| Файлове сховище       | `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`         |
| Пошта                 | `nodemailer`                                                  |
| Push-сповіщення       | `web-push`                                                    |
| AI                    | `ai`, `@ai-sdk/xai`, `openai`, `@mistralai/mistralai`         |
| OAuth і passkeys      | `arctic`, `@simplewebauthn/server`                            |
| Утиліти               | `better-result`, `dotenv`, `luxon`, `metautil`, `nanoid`      |
| Контракти             | `shared` (`workspace:*`)                                      |

Тести — Vitest, збірка — `tsc --build tsconfig.build.json` з посиланням на `../shared` ([tsconfig.build.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.build.json), [tsconfig.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.json)).

## Структура `src`

| Каталог                                                                                                | Вміст                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [app](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app)                   | Логіка застосунку: `features` (по папці на домен), `modules` (опційні модулі `ai`, `oauth`, `push`, `sentry`, `support`), `shared` (спільні домени), `http` (`http-routes.ts`, `ws-routes.ts`, `kernel.ts`, `contract-route.ts`, guard-и), `realtime`, `scheduler` (`app-scheduler.ts`, `jobs/`), `ports`, `start`                                   |
| [config](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config)             | Модулі конфігурації: `app`, `auth`, `cookies`, `cors`, `csp`, `csrf`, `database`, `redis`, `session`, `mail`, `disk`, `push`, `ai`, `mfa`, `webauthn`, `oauth`, `sentry`, `rate-limit`, `throttle-policies` та ін.                                                                                                                                   |
| [vendor](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor)             | Інфраструктурне ядро (не імпортує `app/`): `start/` (`server.ts`, `router.ts`, `static-server.ts`, `state.ts`), `routing/`, `validation/`, `scheduler/`, `utils/` (network, middlewares, session, rate-limit, redis, db, observability, storage, logger…), `contracts/`, `constants/`, `types/`                                                      |
| [database](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database)         | Підключення (`db.ts`, `redis.ts`), транзакції й утиліти (`transaction.ts`, `db-errors.ts`, `db-clock.ts`, `ids.ts`, `pool-options.ts`, `readiness-probe.ts`, `session-check-db.ts`), базова схема (`schema.ts`), таблиці модулів (`modules/*.ts`) і relations (`relations.ts`)                                                                       |
| [drizzle](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle)           | Міграції (`migrations/`, по одній папці на міграцію)                                                                                                                                                                                                                                                                                                 |
| [test-support](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support) | Хелпери для тестів: тимчасова база PostgreSQL, тестовий Redis, фабрики (`factories/`), фікстури зображень                                                                                                                                                                                                                                            |
| [architecture](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture) | Архітектурні тести всього `src/`: граф імпортів (`import-graph.ts`), правила шарів, фіч, модулів і межі ядра, цикли (`layering.spec.ts`); типовий контракт `shared` так, як його компілює споживач ([`shared-time-units.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/shared-time-units.spec.ts)) |
| [scripts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts)           | CLI-скрипти: `create-database.ts`, `seed.ts` і `seed/`, `run-job.ts`, `mfa-keys.ts`, `check-migration-drift.ts`, `send-test-email.ts` та ін. ([README](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/README.md))                                                                                                 |

### Дерево каталогів

Тести (`*.spec.ts`, `*.test.ts`) лежать поруч з кодом і в дереві не показані.

```text
packages/backend/src/
├── index.ts                  # точка входу: bootstrap/startup модулів, старт сервера й планувальника, graceful shutdown
├── app/                      # логіка застосунку (ваш код)
│   ├── features/             # по папці на домен: repository, transformer, service,
│   │                         #   controller, routes.ts / ws-routes.ts (схеми біля маршруту), jobs.ts, тести
│   │   ├── health/           #   ping, ready (перевірки живучості й готовності)
│   │   └── account/  admin/  auth/  avatar/  llm-usage/  main/  mfa/  notifications/
│   │       oauth/  prompts/  push-subscriptions/  support/
│   ├── modules/              # опційні модулі (вилучаються профілем base)
│   │   ├── ai/               #   провайдер, adapters/ (OpenAI, xAI, Mistral), usage/ (облік, бюджет), tool-types.ts
│   │   ├── oauth/            #   ports.ts, routes.ts
│   │   ├── push/             #   config.ts, ports.ts, routes.ts
│   │   ├── sentry/           #   bootstrap.ts, config.ts, error-reporter.ts, sentry-service.ts
│   │   └── support/          #   config.ts, pgvector.sql, routes.ts, ws-routes.ts, seed.ts, seed-prompts.ts
│   ├── shared/               # код, який ділять кілька фіч (шари за суфіксом файлу)
│   │   ├── audit/            #   журнал аудиту, актор, retention
│   │   ├── auth/             #   сесії, throttle, одноразові токени, SMS-провайдери, mfa/ (TOTP, політики)
│   │   ├── communication/    #   user-online-repository.ts
│   │   ├── db/               #   transaction-result.ts
│   │   ├── domain/           #   email.ts, ids.ts, secrets.ts, wire.ts
│   │   ├── errors/           #   AppError, app-error-payload, apply-service-status, controller-error, report-app-error
│   │   ├── http/             #   audit-actor.ts, require-user-id.ts, upload-limits.ts
│   │   ├── notifications/    #   email-service.ts, email-templates.ts
│   │   └── user/             #   user-repository, user-preferences-repository, user-transformer, ролі
│   ├── http/                 # HTTP- і WS-шар застосунку
│   │   ├── http-routes.ts    #   HTTP-таблиця: збирає routes.ts фіч і модулів
│   │   ├── ws-routes.ts      #   WS-таблиця: збирає ws-routes.ts фіч і модулів
│   │   ├── contract-route.ts #   defineRoute, defineAuthenticatedRoute, authenticatedGroup, defineWsRoute
│   │   ├── kernel.ts         #   реєстри middleware (httpMiddlewares, wsMiddlewares)
│   │   └── csrf-guard.ts  permission-guard.ts  ws-permission-guard.ts  response-schema-guards.ts
│   ├── realtime/             # WS-інфраструктура: ws-coordinator, ws-connection-registry, ws-session-auth,
│   │                         #   broadcast-service, ws-presence, admin-ws-channel, синхронізація ролей і сесій
│   ├── scheduler/            # app-scheduler.ts і jobs/ (реєстр index.ts, retention-задачі)
│   ├── queue/                # черга задач: queue-repository (PG), queue-service (enqueue), jobs/ (реєстр), app-queue-worker
│   ├── ports/                # index.ts, types.ts — порти опційних модулів
│   └── start/                # index.ts (WS-хуки), error-reporters.ts, validate-runtime-config.ts
├── config/                   # по модулю на підсистему: app, auth, cors, csp, csrf, database,
│                             #   redis, session, mail, disk, push, ai, mfa, webauthn, oauth, sentry, rate-limit…
├── vendor/                   # інфраструктурне ядро шаблону (не імпортує app/)
│   ├── start/                #   server.ts, router.ts, static-server.ts, static-build-meta.ts, state.ts
│   ├── routing/              #   assemble-route.ts, contract-types.ts, ws-api-dispatcher.ts, serialize-routes.ts,
│   │                         #   define-raw-route.ts і define-ws-route.ts (для тестів)
│   ├── validation/           #   adapters/ (ArkType), checkers/ (cookie, header, parameter), errors/,
│   │                         #   validate-route-payload, validate-response, ws-message-validator
│   ├── scheduler/            #   рушій планувальника: scheduler.ts, job.ts, schedule.ts, job-lease.ts, scheduler-state.ts
│   ├── queue/                #   рушій черги: job.ts, worker.ts, store.ts (QueueStore), payload.ts, backoff.ts
│   ├── utils/                #   context, crypto (secret-box, key-list), db, env, errors, helpers, middlewares, network, observability,
│   │                         #   rate-limit, redis, session, storage (S3), tooling, logger.ts
│   ├── contracts/            #   validator.ts — інтерфейс Validator<T>
│   ├── constants/            #   спільні константи, mime-types
│   └── types/                #   types.d.ts
├── database/                 # db.ts, redis.ts, schema.ts, relations.ts, transaction.ts, db-errors.ts,
│   │                         #   db-clock.ts, ids.ts, pool-options.ts, readiness-probe.ts, session-check-db.ts
│   └── modules/              #   таблиці модулів: ai.ts, oauth.ts, push.ts, support.ts
├── drizzle/
│   └── migrations/           # згенеровані drizzle-kit, папка на міграцію
├── scripts/                  # CLI: create-database, seed (+ seed/), run-job, mfa-keys, user-set-role, send-test-email…
├── architecture/             # архітектурні тести: import-graph.ts, layering.spec.ts, shared-time-units.spec.ts
└── test-support/             # тимчасова БД, тестовий Redis, factories/, фікстури
```

Новий домен додається однаково: папка `features/<назва>/` з її repository, transformer, service, controller і `routes.ts` та рядок у `app/http/http-routes.ts`. Покроково — [Додавання фічі](/backend/adding-a-feature).

Модулі імпортуються через аліаси `#app/*`, `#config/*`, `#vendor/*`, `#database/*`, `#drizzle/*` та `#logger` — див. [Структура проєкту](/guide/project-structure).

Бізнес-логіка розкладена шарами `repository → transformer → service → controller → route`, а контракти запитів/відповідей описуються в `shared` ([README.md](https://github.com/Blazheiko/vibe-template/blob/main/README.md)).

## Куди далі

- [Архітектура](/backend/architecture)
- [Життєвий цикл запиту](/backend/request-lifecycle)
- [Конфігурація](/backend/configuration)
- [Маршрутизація](/backend/routing)
- [Middleware](/backend/middlewares)
- [База даних](/backend/database)
- [Автентифікація](/backend/auth)
- [Вхід через соцмережі](/backend/oauth)
- [Безпека](/backend/security)
- [Додавання фічі](/backend/adding-a-feature)
