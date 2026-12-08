---
sidebar:
    group: tutorials
    order: 20
---

# Генератор ресурсу

`pnpm gen:resource <name>` (або `make gen-resource ARGS=<name>`) пише повну фічу бекенду у [формі фічі](/backend/architecture): записи користувача, який увійшов, зі списком, читанням, створенням, зміною й видаленням. Результат проходить `make check` як є; далі ви підганяєте його під потрібний ресурс. Код: [scripts/gen-resource.mjs](https://github.com/Blazheiko/vibe-template/blob/main/scripts/gen-resource.mjs).

```bash
pnpm gen:resource demo-items
pnpm gen:resource news --singular news-item   # коли однина — не «множина без -s»
pnpm gen:resource --remove demo-items         # прибирає ще не злиту фічу
```

## Назва

`<name>` — множина в kebab-case (`demo-items`), до 40 символів. Решта назв походить від неї:

| Що                      | `demo-items`                                                                     |
| ----------------------- | -------------------------------------------------------------------------------- |
| Папки, префікс URL      | `app/features/demo-items/`, `shared/src/features/demo-items/`, `/api/demo-items` |
| Таблиця, змінна Drizzle | `demo_items`, `demoItems`                                                        |
| Id рядка (ADR 0007)     | `DemoItemId` у `database/ids.ts`, параметр шляху `:demoItemId`                   |
| Файли шарів             | `demo-item-repository.ts`, `demo-item-service.ts`, …                             |
| Експорти                | `demoItemContracts`, `demoItemRoutes`, `demoItemService`, …                      |
| Міграція                | `<timestamp>_create_demo_items`                                                  |

Однина: `-ies` → `-y`, `-sses`/`-xes`/`-ches`/`-shes` і приголосна + `-uses` (`statuses`) → без `-es`, інакше без кінцевого `-s`; перевірте надруковані назви й передайте `--singular`, коли правило помиляється. Слово, у якого однина збігається з множиною (`data`), генератор не приймає. Ще до запису він відхиляє назву, для якої вже є папка, таблиця, id, контракт, шлях або префікс маршрутів; назву, ідентифікатори якої збігаються з тим, що імпортує згенерований код, або з глобальними (`results` → `Result` з better-result, `errors` → `Error`); і назву, wire-типи якої `shared` уже експортує (`notification-items` → `NotificationItem`).

## Що він пише

| Файл                                                                    | Шар                                                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `packages/backend/src/database/schema.ts` (додана таблиця)              | таблиця `title varchar(200)`, `body text`, мітки часу, власник з `ON DELETE CASCADE` |
| `packages/backend/src/database/ids.ts` (два рядки)                      | бренд id рядка                                                                       |
| `packages/backend/src/drizzle/migrations/<timestamp>_create_<table>/`   | міграція, яку пише `drizzle-kit generate` (база не потрібна)                         |
| `app/features/<name>/<one>-repository.ts`                               | запити Drizzle, кожен обмежений власником                                            |
| `app/features/<name>/<one>-transformer.ts` + `.spec.ts`                 | wire-форма, кожне поле назване явно                                                  |
| `app/features/<name>/<one>-service.ts` + `.spec.ts`                     | `AppResult` для «не знайдено» і порожньої зміни                                      |
| `app/features/<name>/<one>-controller.ts`                               | хендлери `(context, userId)`, id зі шляху через `<One>Id.parse`                      |
| `app/features/<name>/routes.ts`                                         | `authenticatedGroup` зі схемами біля кожного маршруту                                |
| `app/features/<name>/index.ts`                                          | публічна поверхня для інших фіч                                                      |
| `app/features/<name>/<one>-repository.pg.test.ts`                       | репозиторій на PostgreSQL (`make test-pg`)                                           |
| `packages/backend/src/app/routes/http-routes.ts` (два рядки)            | реєстрація групи                                                                     |
| `packages/shared/src/features/<name>/contract.ts`                       | клієнтський дескриптор п'яти маршрутів; його імпортує браузер, схеми — лише як типи  |
| `packages/shared/src/features/<name>/schemas.ts`                        | тіла створення й зміни та схеми відповідей (allow-list)                              |
| `documentation/backend/<name>.md`, `documentation/en/backend/<name>.md` | заготовка документації в обох локалях, у групі «Бекенд»                              |

Маршрути, усі за `session_web`, `csrf_guard` і `auth_guard`:

| Метод    | Шлях                   | Відповідь                                              |
| -------- | ---------------------- | ------------------------------------------------------ |
| `GET`    | `/api/<name>`          | `{ status, items }`, найновіші 100                     |
| `POST`   | `/api/<name>`          | `{ status, item }`                                     |
| `GET`    | `/api/<name>/:<one>Id` | `{ status, item }`, `404` для рядка іншого користувача |
| `PATCH`  | `/api/<name>/:<one>Id` | `{ status, item }`; жодного поля → `400`               |
| `DELETE` | `/api/<name>/:<one>Id` | `{ status, id }`                                       |

Файлам у `shared` index не потрібен: їх імпортують як `shared/features/<name>/contract` і `shared/features/<name>/schemas` (exports `./features/*/contract` і `./features/*/schemas` у [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)). `route-contracts.spec.ts` знаходить кожен `shared/src/features/*/contract.ts`, а `check-bundle-graph` падає, коли в бандлі фронтенду є `schemas.ts` папки фічі. Тож генератор править три наявні файли: `schema.ts`, `ids.ts` і `http-routes.ts`. Фічі, написані до цієї розкладки, лишаються в `shared/src/contracts/`, `shared/src/schemas/` і `shared/src/responses/`.

Кожен файл відформатовано Prettier, і він починається з позначки `// Generated by pnpm gen:resource <name>.` (сторінка — `<!-- Generated by pnpm gen:resource <name> -->` після frontmatter; таблиця — такий самий коментар над нею). Якщо крок не вдався (не знайдено місця реєстрації, помилка drizzle-kit), генератор повертає дерево до попереднього стану.

Створення не має обмеження частоти й ліміту записів на користувача: додайте `rateLimit` маршруту й перевірку кількості в сервісі, якщо ресурсу це потрібно.

## Після генерації

1. Змініть таблицю в `database/schema.ts` і запустіть `make db-generate ARGS="--name <зміна>"` (до злиття фічі можна також `--remove` і згенерувати знову).
2. Змінюйте схеми запитів, схему відповіді й трансформер разом; spec трансформера показує, що колонка потрапляє у відповідь, лише коли трансформер її називає.
3. Правила ресурсу — у сервіс і його spec.
4. `make db-migrate`, `make dev`, виклик маршрутів; `make check`; `make test-pg` запускає тест репозиторію.
5. Замініть заготовку документації описом ресурсу в обох локалях.

Туторіал [Як додати фічу](/backend/adding-a-feature) починається з `pnpm gen:resource notes` і пояснює кожен згенерований файл: його код, скорочений до списку й створення, і що в ньому змінюють.

## Видалення згенерованої фічі

`pnpm gen:resource --remove <name>` видаляє дві папки фічі (`app/features/<name>/`, `shared/src/features/<name>/`), сторінки документації й міграцію `*_create_<table>` і прибирає додані рядки з `schema.ts`, `ids.ts` і `http-routes.ts`; порожня `shared/src/features/` теж зникає. Після цього `make check` зелений, як до генерації. Рядки, які ви змінили в цих файлах вручну, команда називає, а не вгадує.

Команда — для фічі, яку ще не злито, і вона нічого не змінює, якщо не виконано хоч одну умову:

- кожен файл, який вона видалила б, має позначку для цієї назви, у папках немає доданих вручну файлів, а блок таблиці в `schema.ts` має позначку: написану вручну фічу (`--remove notifications`) команда не чіпає, хоч би що казав `--singular`;
- жодної цілі немає в `origin/dev`, `origin/main`, `dev` чи `main`: злита міграція може бути десь застосована й ніколи не змінюється й не видаляється. Таку фічу прибирають вручну з новою міграцією, яка видаляє таблицю. `--force` пропускає лише цю перевірку, для локального експерименту.

Друга перевірка читає локальні refs: спершу `git fetch`. Без `origin/dev`/`origin/main` або з fetch, старшим за добу, команда друкує попередження. Локальна база, що застосувала міграцію, зберігає таблицю: видаліть її самі.

## Тести

`scripts/gen-resource.test.mjs` (частина `make check` через `pnpm test:scripts`) генерує фічу в тимчасову копію файлів, які змінює генератор: назви й відхилені назви (назва в коментарі, як `NoteId` в `ids.ts`, нічого не займає), файли, позначки й реєстрації, те, що жоден index `shared` не змінюється, що контракт під час виконання імпортує лише хелпер контракту, те, що `--remove` повертає кожен змінений файл байт у байт, ніколи не чіпає написаної вручну фічі (`notifications`, `mfa --singular mf`, `websocket --singular ws`), файлу, доданого чи зміненого вручну, або фічі, закоміченої в `dev`, а також відкат невдалого запуску. Міграцію і згенерований код перевіряє приймальний прогін: `pnpm gen:resource demo-items && make check`, потім `pnpm gen:resource --remove demo-items && make check`, обидва зелені.
