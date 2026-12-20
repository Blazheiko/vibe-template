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

## Шари і шлях одного запиту

Код фічі розкладено шарами, і запит проходить їх в одному порядку:

```mermaid
flowchart LR
  R["Route<br/>routes.ts"] --> C["Controller<br/>*-controller.ts"]
  C --> S["Service<br/>*-service.ts"]
  S --> Repo["Repository<br/>*-repository.ts"]
  Repo --> DB[("PostgreSQL")]
  S --> T["Transformer<br/>*-transformer.ts"]
```

- **Route** каже, який URL і яка схема тіла ведуть до якого контролера.
- **Controller** бере перевірені дані з `context` і викликає сервіс.
- **Service** — бізнес-правила; очікувані помилки повертає як `Result`, а не кидає (виняток — лише збій БД чи Redis).
- **Repository** — запити до бази через Drizzle.
- **Transformer** будує з рядка бази об'єкт відповіді без чутливих полів.

Так проходить `PATCH /api/account/profile` (зміна імені й налаштувань) у фічі `account`:

1. [`features/account/routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/routes.ts) — маршрут `contracts.updateProfile` у групі `account` з middleware `session_web → csrf_guard → auth_guard`; тіло перевіряє схема `UpdateProfileInputSchema`.
2. [`account-controller.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/account-controller.ts) — `AccountController.updateProfile` передає тіло й токен сесії в сервіс і віддає результат через `respond`.
3. [`account-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/account-service.ts) — `accountService.updateProfile` перевіряє часовий пояс, ліміт змін і сесію, а потім в одній транзакції пише ім'я (якщо його передано) й налаштування.
4. [`user-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts) і [`user-preferences-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-preferences-repository.ts) — `updateNameIfSessionToken` і `applyPatch` виконують SQL.
5. [`profile-transformer.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/profile-transformer.ts) — `profileTransformer.serialize` збирає профіль для відповіді.

Код кожного кроку з поясненнями — у посібнику [Від HTTP-запиту до контролера](/guide/http-request) і [Від контролера до HTTP-відповіді](/guide/http-response).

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
| [app](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app)                   | Логіка застосунку: `features` (по папці на домен), `modules` (опційні модулі `ai`, `oauth`, `push`, `sentry`, `support`), `shared` (спільні домени), `http` (`http-routes.ts`, `ws-routes.ts`, `kernel.ts`, `contract-route.ts`, guard-и), `realtime`, `scheduler` (`app-scheduler.ts`, `jobs/`), `queue`, `ports`, `start`                          |
| [config](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config)             | Модулі конфігурації: `app`, `auth`, `cookies`, `cors`, `csp`, `csrf`, `database`, `redis`, `session`, `mail`, `disk`, `push`, `ai`, `mfa`, `webauthn`, `oauth`, `sentry`, `rate-limit`, `throttle-policies` та ін.                                                                                                                                   |
| [vendor](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor)             | Інфраструктурне ядро (не імпортує `app/`): `start/` (`server.ts`, `router.ts`, `static-server.ts`, `state.ts`), `routing/`, `validation/`, `scheduler/`, `queue/`, `utils/` (network, middlewares, session, rate-limit, redis, db, observability, storage, logger…), `contracts/`, `constants/`, `types/`                                            |
| [database](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database)         | Підключення до PostgreSQL (`db.ts`) і Redis (`redis.ts` та `redis-*.ts`), транзакції (`transaction.ts`), помилки БД (`db-errors.ts`), базова схема (`schema.ts`), таблиці модулів (`modules/*.ts`), relations (`relations.ts`) і перевірки готовності                                                                                                |
| [drizzle](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle)           | Міграції (`migrations/`, по одній папці на міграцію)                                                                                                                                                                                                                                                                                                 |
| [test-support](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support) | Хелпери для тестів: тимчасова база PostgreSQL, тестовий Redis, фабрики (`factories/`), фікстури зображень                                                                                                                                                                                                                                            |
| [architecture](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture) | Архітектурні тести всього `src/`: граф імпортів (`import-graph.ts`), правила шарів, фіч, модулів і межі ядра, цикли (`layering.spec.ts`); типовий контракт `shared` так, як його компілює споживач ([`shared-time-units.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/shared-time-units.spec.ts)) |
| [scripts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts)           | CLI-скрипти: `create-database.ts`, `seed.ts` і `seed/`, `run-job.ts`, `mfa-keys.ts`, `check-migration-drift.ts`, `send-test-email.ts` та ін. ([README](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/README.md))                                                                                                 |

### Дерево каталогів

Верхні рівні; вміст кожної папки — на [GitHub](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src). Тести (`*.spec.ts`, `*.test.ts`) лежать поруч з кодом.

```text
packages/backend/src/
├── index.ts          # точка входу: bootstrap/startup модулів, старт сервера й планувальника, graceful shutdown
├── app/              # застосунок (ваш код)
│   ├── features/     #   по папці на домен: routes.ts, controller, service, repository, transformer, тести
│   ├── modules/      #   опційні модулі ai, oauth, push, sentry, support (профіль base їх вилучає)
│   ├── shared/       #   код кількох фіч за доменами: audit, auth, communication, db, domain, errors, http, notifications, user
│   ├── http/         #   таблиці маршрутів, defineRoute / authenticatedGroup, реєстр middleware (kernel.ts), guard-и
│   ├── realtime/     #   WebSocket: координатор, реєстр з'єднань, presence, broadcast-service
│   ├── scheduler/    #   задачі планувальника (jobs/) і app-scheduler.ts
│   ├── queue/        #   черга задач: PG-сховище, enqueue, реєстр типів, worker
│   ├── ports/        #   порти опційних модулів
│   └── start/        #   WS-хуки, репортери помилок, перевірка конфігурації
├── config/           # по модулю на підсистему (читає й перевіряє env)
├── vendor/           # ядро шаблону (не імпортує app/)
│   ├── start/        #   uWS-сервер, роутер, статика, стан процесу
│   ├── routing/      #   складання маршрутів із контрактів, WS-диспетчер, /doc/routes
│   ├── validation/   #   адаптер ArkType, checkers сирого транспорту, ValidationError
│   ├── scheduler/    #   рушій планувальника
│   ├── queue/        #   рушій черги задач
│   ├── utils/        #   мережа, middleware, сесії, rate limit, Redis, БД, логер, S3…
│   ├── contracts/    #   інтерфейс Validator<T>
│   ├── constants/    #   спільні константи
│   └── types/        #   types.d.ts (HttpContext, RouteConfig…)
├── database/         # підключення до PostgreSQL і Redis, транзакції, схема, relations, таблиці модулів (modules/)
├── drizzle/          # міграції drizzle-kit, папка на міграцію
├── scripts/          # CLI-скрипти (seed, run-job, mfa-keys, user-set-role…)
├── architecture/     # архітектурні тести (граф імпортів, правила шарів)
└── test-support/     # тимчасова БД, тестовий Redis, фабрики, фікстури
```

Новий домен додається однаково: папка `features/<назва>/` з її repository, transformer, service, controller і `routes.ts` та рядок у `app/http/http-routes.ts`. Покроково — [Додавання фічі](/backend/adding-a-feature).

Модулі імпортуються через аліаси `#app/*`, `#config/*`, `#vendor/*`, `#database/*`, `#drizzle/*` та `#logger` — див. [Структура проєкту](/guide/project-structure).

Контракти запитів і відповідей (метод, шлях, схеми) описуються в пакеті [`shared`](/shared/).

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
