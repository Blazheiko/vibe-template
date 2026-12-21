---
sidebar:
    group: guide
    order: 10
---

# Структура проєкту

Репозиторій — pnpm workspace. До нього входять усі пакети з `packages/*` і пакет `documentation` ([pnpm-workspace.yaml](https://github.com/Blazheiko/vibe-template/blob/main/pnpm-workspace.yaml)):

<!-- snippet: pnpm-workspace.yaml -->

```yaml
packages:
    - 'packages/*'
    - 'documentation'
```

## Пакети workspace

| Пакет           | Шлях                | Призначення                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend`       | `packages/backend`  | HTTP/WebSocket-сервер на uWebSockets.js, Drizzle, Redis, S3, пошта, AI ([package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json))                                                                                                                                                                                                                                                                                                                                                                                                            |
| `frontend`      | `packages/frontend` | Vue 3 + Vite застосунок: PWA, i18n, Pinia, Vitest, Playwright e2e ([package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json))                                                                                                                                                                                                                                                                                                                                                                                                                |
| `shared`        | `packages/shared`   | Спільні контракти: `access`, `api-prefix`, `audit`, `brand`, `brands`, `contracts`, `dev-backend`, `enums`, `errors`, `guards`, `limits`, `mfa`, `notifications`, `patterns`, `product`, `responses`, `schemas`, `utils`, `ws-client` — окремі subpath exports ([package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)). Каталог `features/<name>/` (`contract.ts`, `schemas.ts`) у свіжому шаблоні відсутній: його створює `pnpm gen:resource <name>`, а експорти `shared/features/*/contract` і `shared/features/*/schemas` вже оголошено |
| `landing`       | `packages/landing`  | Статичний лендінг шаблону з кнопками входу й реєстрації: Vue 3 + Vite, пререндер без JavaScript, nginx-образ ([Лендінг](/landing/), [package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/landing/package.json))                                                                                                                                                                                                                                                                                                                                                |
| `documentation` | `documentation`     | Цей сайт документації на VitePress ([package.json](https://github.com/Blazheiko/vibe-template/blob/main/documentation/package.json))                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Фронтенд, бекенд і лендінг використовують пакет `shared` для спільного коду, наприклад типів даних. **Для розробки запустіть `make dev`.** Команда автоматично збере `shared` і бекенд перед запуском серверів.

- **Під час розробки** збережіть файл у `packages/shared/src`. Усі три сервери розробки й Vitest читають ці файли напряму завдяки [налаштуванню shared-source](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json).
- **Під час перевірки змін** команди `pnpm typecheck` та `pnpm lint` самі збирають пакет у каталог `packages/shared/dist`.
- **Для випуску застосунку** команда `make build` збирає пакети в порядку залежностей. Якщо після зміни `shared` запускаєте `vite build` напряму, спочатку виконайте `pnpm build:shared` у корені репозиторію. Для фінальної збірки та Docker потрібні зібрані файли.

## Ключові каталоги

```
.
├── packages/
│   ├── backend/
│   │   ├── src/
│   │   │   ├── app/        # features, modules, shared, http, realtime, scheduler, queue, ports, start
│   │   │   ├── config/     # конфігурація (app, auth, cors, csp, csrf, database, mail, redis…)
│   │   │   ├── database/   # db.ts, redis.ts, schema.ts, relations.ts, modules/
│   │   │   ├── drizzle/    # migrations/ (згенеровані drizzle-kit)
│   │   │   ├── scripts/    # CLI: create-database, seed, run-job, ключі…
│   │   │   ├── vendor/     # ядро: start, routing, validation, scheduler, queue, utils, constants, contracts, types
│   │   │   ├── architecture/ # layering.spec.ts: правила шарів, межа ядра
│   │   │   ├── test-support/ # тимчасова БД, тестовий Redis, factories/, фікстури
│   │   │   └── index.ts    # точка входу
│   │   └── drizzle.config.ts
│   ├── frontend/           # src/, public/, e2e/ (Playwright), vite.sw.config.ts
│   ├── shared/             # src/{access,api-prefix,audit,brand,brands,contracts,dev-backend,enums,errors,guards,limits,mfa,notifications,patterns,product,responses,schemas,utils,ws-client}, test/
│   └── landing/            # src/{components,content,styles}, build/ (адреси, пререндер, перевірки), nginx/
├── documentation/          # VitePress
├── Dockerfile
├── init.sh                 # make init: install, build-shared, make check, build
├── feature_list.json
└── pnpm-workspace.yaml
```

Згенеровані каталоги (`dist/`, `node_modules/`, звіти Playwright, coverage) вручну не редагуються ([AGENTS.md](https://github.com/Blazheiko/vibe-template/blob/main/AGENTS.md)).

## Аліаси імпортів бекенду

Бекенд використовує Node.js subpath imports (`#...`). Вони оголошені двічі: у `imports` [packages/backend/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json) — для рантайму (вказують на `dist/`), і в `compilerOptions.paths` [packages/backend/tsconfig.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.json) — для TypeScript (вказують на `src/`).

| Аліас         | Рантайм (`package.json`)        | TypeScript (`tsconfig.json`) |
| ------------- | ------------------------------- | ---------------------------- |
| `#app/*`      | `./dist/app/*`                  | `./src/app/*`                |
| `#config/*`   | `./dist/config/*`               | `./src/config/*`             |
| `#vendor/*`   | `./dist/vendor/*`               | `./src/vendor/*`             |
| `#database/*` | `./dist/database/*`             | `./src/database/*`           |
| `#logger`     | `./dist/vendor/utils/logger.js` | `./src/vendor/utils/logger`  |
| `#drizzle/*`  | `./dist/drizzle/*`              | `./src/drizzle/*`            |

::: tip
Додаючи новий аліас, оновлюйте обидва місця одночасно. Цілі в `paths` задаються явними відносними шляхами (`./src/...`) — `baseUrl` не використовується.
:::

## Закріплені версії інструментів

Згідно з [AGENTS.md](https://github.com/Blazheiko/vibe-template/blob/main/AGENTS.md):

- **TypeScript `6.0.3`** — закріплено в корені ([package.json](https://github.com/Blazheiko/vibe-template/blob/main/package.json)) і в пакетах (`backend`, `frontend`, `shared`, `landing`, `documentation`). Версії слід тримати узгодженими.
- **`@typescript-eslint/*`** утримуються на сумісній з TS 6 лінії через `pnpm.overrides` у кореневому `package.json`; оновлюйте їх разом із `typescript-eslint`.
- **Без `baseUrl`** у `tsconfig` бекенду: він deprecated у TypeScript 6 і перестане працювати в TypeScript 7.
- **`drizzle-orm` і `drizzle-kit` `1.0.0-rc.5`** — release candidate; оновлювати обидва разом до однієї точної версії. Relations — Relational Queries v2 (`defineRelations` у [relations.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts)), міграції — у форматі «тека на міграцію» 1.0 ([migrations](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations)).
- **Node.js `^24.22.2`**, **pnpm `>=9`** (`packageManager: pnpm@9.15.0`).

Детальніше про бекенд — у розділі [Бекенд](/backend/), про команди — у [Скриптах](/reference/scripts).
