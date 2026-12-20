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
pnpm gen:resource --remove demo-items --force-edits   # … і тоді, коли її файли чи таблицю змінено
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

Однина: `-ies` → `-y`, `-sses`/`-xes`/`-ches`/`-shes` і приголосна + `-uses` (`statuses`) → без `-es`, інакше без кінцевого `-s`; перевірте надруковані назви й передайте `--singular`, коли правило помиляється. Слово, у якого однина збігається з множиною (`data`), генератор не приймає, як і пару, що дає той самий ідентифікатор (`demo-1items --singular demo1items` → `Demo1items` і для списку, і для рядка). Ще до запису він відхиляє дві однакові похідні назви (ідентифікатори, файли, назви PostgreSQL); назву, індекс чи обмеження якої (`<table>_user_id_id_idx`, `<table>_user_id_users_id_fkey`, `<table>_pkey`, `<table>_id_seq`) уже є в `schema.ts` чи в міграції; назву, для якої вже є папка, таблиця, id, контракт, шлях або префікс маршрутів; назву, ідентифікатори якої збігаються з тим, що імпортує згенерований код, або з глобальними (`results` → `Result` з better-result, `errors` → `Error`); і назву, wire-типи якої `shared` уже експортує (`notification-items` → `NotificationItem`).

## Що він пише

| Файл                                                                    | Шар                                                                                                                                                                                                            |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/backend/src/database/schema.ts` (додана таблиця)              | таблиця `title varchar(200)`, `body text`, `revision integer` (від 1), мітки часу, власник з `ON DELETE CASCADE`                                                                                               |
| `packages/backend/src/database/ids.ts` (два рядки)                      | бренд id рядка                                                                                                                                                                                                 |
| `packages/backend/src/drizzle/migrations/<timestamp>_create_<table>/`   | міграція, яку пише `drizzle-kit generate` (база не потрібна)                                                                                                                                                   |
| `app/features/<name>/<one>-repository.ts`                               | запити Drizzle, кожен обмежений власником; зміна й видалення — ще й `revision`                                                                                                                                 |
| `app/features/<name>/<one>-transformer.ts` + `.spec.ts`                 | wire-форма, кожне поле назване явно                                                                                                                                                                            |
| `app/features/<name>/<one>-service.ts` + `.spec.ts`                     | `AppResult` для «не знайдено», застарілої `revision` і порожньої зміни                                                                                                                                         |
| `app/features/<name>/<one>-controller.ts`                               | хендлери `(context, userId)`, id зі шляху через `<One>Id.parse`                                                                                                                                                |
| `app/features/<name>/routes.ts` + `.spec.ts`                            | `authenticatedGroup` зі схемами біля кожного маршруту; спека запускає валідатори маршрутів на `revision`                                                                                                       |
| `app/features/<name>/index.ts`                                          | публічна поверхня для інших фіч                                                                                                                                                                                |
| `app/features/<name>/<one>-repository.pg.test.ts`                       | репозиторій і сервіс на PostgreSQL (`make test-pg`): власник, гонка двох змін, застаріле видалення; користувачів створює `createFactories` ([Фабрики тестових даних](/backend/testing#фабрики-тестових-даних)) |
| `packages/backend/src/app/http/http-routes.ts` (два рядки)              | реєстрація групи                                                                                                                                                                                               |
| `packages/shared/src/features/<name>/contract.ts`                       | клієнтський дескриптор п'яти маршрутів; його імпортує браузер, схеми — лише як типи                                                                                                                            |
| `packages/shared/src/features/<name>/schemas.ts`                        | тіла створення й зміни та схеми відповідей (allow-list)                                                                                                                                                        |
| `documentation/backend/<name>.md`, `documentation/en/backend/<name>.md` | заготовка документації в обох локалях, у групі «Бекенд»                                                                                                                                                        |

Маршрути, усі за `session_web`, `csrf_guard` і `auth_guard`:

| Метод    | Шлях                   | Відповідь                                                                                              |
| -------- | ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET`    | `/api/<name>`          | курсорна сторінка `{ status, items, nextCursor }`, новіші першими; `cursor`, `limit` 1–100 (типово 20) |
| `POST`   | `/api/<name>`          | `{ status, item }`                                                                                     |
| `GET`    | `/api/<name>/:<one>Id` | `{ status, item }`, `404` для рядка іншого користувача                                                 |
| `PATCH`  | `/api/<name>/:<one>Id` | `{ status, item }`; тіло називає `revision`; жодного поля → `400`, застаріла → `409`                   |
| `DELETE` | `/api/<name>/:<one>Id` | `{ status, id }`; `?revision=`, застаріла → `409`                                                      |

### Оптимістичне блокування

Кожен рядок має `revision`: `1` під час створення і на одиницю більше з кожною зміною. Клієнт надсилає назад ту `revision`, яку прочитав: `PATCH` — у тілі, `DELETE` — як `?revision=` (у `DELETE` немає тіла, див. [`body-methods.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/body-methods.ts)). Згенерований `update()` пише з умовою `WHERE id AND user_id AND revision` і в тому самому `UPDATE` ставить `revision = revision + 1`; `delete()` так само називає `revision`. Із двох змін з одного читання перша бере блокування рядка й збільшує `revision`; друга чекає на це блокування, а коли PostgreSQL перевіряє її `WHERE` знову (READ COMMITTED), бачить нову `revision` і нічого не змінює.

`revision` обмежена своєю колонкою `integer` (int4), від 1 до 2147483647, і в тілі `PATCH`, і в `?revision=`: більше число — це `422 validation_failed` від схеми маршруту, а не помилка PostgreSQL (`22003`, тобто `500`); `routes.spec.ts` перевіряє обидва валідатори.

Запис, який не зачепив жодного рядка, розрізняє читання з умовою на власника (`missingOrStale` у сервісі): рядок користувача є, отже `revision` застаріла — `409 conflict` з `reason: "stale_revision"` ([каталог помилок](/backend/errors)); або такого рядка користувача немає — `404`, так само для рядка іншого користувача, тож відповідь нічого про нього не каже. Читання йде після запису: рядок, видалений між ними, відповідає `404`, і це правда на той момент. Термін той самий, що в `user_preferences.revision` ([user-preferences-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-preferences-repository.ts)). Фронтенд — у [Як додати екран](/frontend/adding-a-screen#запис-змінили-в-іншіи-вкладці).

Файлам у `shared` index не потрібен: їх імпортують як `shared/features/<name>/contract` і `shared/features/<name>/schemas` (exports `./features/*/contract` і `./features/*/schemas` у [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)). `route-contracts.spec.ts` знаходить кожен `shared/src/features/*/contract.ts`, а `check-bundle-graph` падає, коли в бандлі фронтенду є `schemas.ts` папки фічі. Тож генератор править три наявні файли: `schema.ts`, `ids.ts` і `http-routes.ts`. Фічі, написані до цієї розкладки, лишаються в `shared/src/contracts/`, `shared/src/schemas/` і `shared/src/responses/`.

Кожен файл відформатовано Prettier, і він починається з позначки `// Generated by pnpm gen:resource <name> (sha256:<hash>).` (сторінка — `<!-- Generated by pnpm gen:resource <name> (sha256:<hash>) -->` після frontmatter; таблиця — такий самий коментар над нею). Хеш — перші 16 шістнадцяткових цифр SHA-256 того, що написав генератор (файлу або блоку таблиці від позначки до закривальної `)`), без самого хеша: за ним `--remove` розпізнає ручну зміну. Папку міграції пише drizzle-kit, тож позначка — SQL-коментар у першому рядку `migration.sql`: `-- Generated by pnpm gen:resource <name> (sha256:<hash>; snapshot.json sha256:<hash>).` — хеш самого `migration.sql` (без цього хеша), потім хеш кожного іншого файлу, який drizzle-kit записав у папку. Мігратор виконує коментар разом із першою інструкцією, а перевірка дрейфу читає лише знімки, тож позначка нічого не змінює ні для `make db-migrate`, ні для `make check`. Якщо крок не вдався (не знайдено місця реєстрації, помилка drizzle-kit), генератор повертає дерево до попереднього стану.

## Міграція

Міграцію пише `drizzle-kit generate` з тимчасовим конфігом без налаштувань бази (як перевірка дрейфу міграцій [check-migration-drift.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/check-migration-drift.ts), див. [Тестування](/backend/testing)), тож не потрібні ні `.env`, ні PostgreSQL. Дві перевірки тримають її міграцією лише цієї таблиці:

- **Перед будь-яким записом** генератор запускає drizzle-kit на тимчасовій копії міграцій проти поточного `schema.ts`. Якщо той написав би міграцію, у `schema.ts` є зміна без міграції, і drizzle-kit поклав би її в міграцію фічі: генератор відмовляється, друкує SQL цієї зміни й нічого не змінює. Спершу додайте її міграцію (`make db-generate`) або скасуйте зміну.
- **Після** drizzle-kit знову пише в тимчасову копію, а нова папка потрапляє в `src/drizzle/migrations/` лише тоді, коли це одна міграція `*_create_<table>`, чий `migration.sql` містить `CREATE TABLE "<table>"`, її індекс `<table>_user_id_id_idx` і зовнішній ключ `<table>_user_id_users_id_fkey` на `users`, і нічого більше. Інакше вся фіча прибирається назад.

Створення не має обмеження частоти й ліміту записів на користувача: додайте `rateLimit` маршруту й перевірку кількості в сервісі, якщо ресурсу це потрібно.

## Після генерації

1. Змініть таблицю в `database/schema.ts` і запустіть `make db-generate ARGS="--name <зміна>"` (до злиття фічі й до цієї міграції можна натомість `--remove` і згенерувати знову: таблицю тоді вже змінено, тож `--remove --force-edits`).
2. Змінюйте схеми запитів, схему відповіді й трансформер разом; spec трансформера показує, що колонка потрапляє у відповідь, лише коли трансформер її називає.
3. Правила ресурсу — у сервіс і його spec.
4. `make db-migrate`, `make dev`, виклик маршрутів; `make check`; `make test-pg` запускає тест репозиторію.
5. Замініть заготовку документації описом ресурсу в обох локалях.

Туторіал [Як додати фічу](/backend/adding-a-feature) починається з `pnpm gen:resource notes` і пояснює кожен згенерований файл: його код, скорочений до списку й створення, і що в ньому змінюють.

## Видалення згенерованої фічі

`pnpm gen:resource --remove <name>` видаляє дві папки фічі (`app/features/<name>/`, `shared/src/features/<name>/`), сторінки документації й міграцію `*_create_<table>` і прибирає додані рядки з `schema.ts`, `ids.ts` і `http-routes.ts`; порожня `shared/src/features/` теж зникає. Після цього `make check` зелений, як до генерації.

Команда — для фічі, яку ще не злито, і працює за принципом «усе або нічого». Спершу вона планує кожне видалення й кожну правку та перевіряє їх; якщо не виконано хоч одну умову, вона відмовляється, перелічує всі причини й нічого не змінює:

- **Написане генератором:** кожен файл, який вона видалила б, має позначку для цієї назви, у папках немає доданих вручну файлів, а блок таблиці в `schema.ts` має позначку. Написану вручну фічу (`--remove notifications`) команда не чіпає, хоч би що казав `--singular`.
- **Незмінене відтоді:** вміст кожного файлу, блоку таблиці й кожного файлу папки міграції (`migration.sql`, `snapshot.json`) досі має хеш зі своєї позначки. Змінений вами файл, таблицю чи міграцію (колонка, правило в сервісі, заповнена сторінка-заготовка, інша довжина `title` у `migration.sql`) команда не видаляє й називає змінений файл, тож ваша робота не губиться; `--force-edits` видаляє їх попри зміни, коли ви справді хочете їх викинути. Файл без хеша (від старішого генератора) вважається зміненим, так само папка міграції без позначки чи без файлу зі своєї позначки. Файл, доданий вручну в папку міграції, команда відхиляє навіть із `--force-edits`.
- **Реєстрації як згенеровано:** у `ids.ts`, `schema.ts` і `http-routes.ts` додані рядки знайдено в згенерованому вигляді, кожен один раз, і після їх видалення не лишається жодної назви фічі. Рядок реєстрації, змінений вручну (`demoItemRoutes, // mine`), команда відхиляє навіть із `--force-edits`: поверніть його до згенерованого вигляду або приберіть фічу вручну.
- **Найновіша міграція:** `migration.sql` досі містить лише таблицю, індекс і зовнішній ключ, і жодна пізніша міграція на ній не будується: drizzle-kit 1.0 зчіплює міграції через `snapshot.json`, чиї `prevIds` називають `id` попереднього знімка, тож міграцію видаляють лише тоді, коли після неї немає іншої. Із двома згенерованими фічами спершу приберіть новішу (і за потреби згенеруйте її знову). Міграція, яку ви згенерували для зміни таблиці (`make db-generate`), теж іде після неї: спершу видаліть її папку вручну або залиште фічу.
- **Ніщо інше її не використовує:** жоден файл у `packages/*/src` поза згенерованим набором не імпортує `features/<name>/` (фіча бекенду, сторінка фронтенду через `shared/features/<name>/contract`) і не бере константу таблиці чи id рядка зі схеми або ids (`relations.ts`), і жодна сторінка документації не посилається на її сторінку. Спершу приберіть ці використання; `--force-edits` цю перевірку не пропускає.
- **Не злите:** жодної цілі немає в `origin/dev`, `origin/main`, `dev` чи `main`: злита міграція може бути десь застосована й ніколи не змінюється й не видаляється. `--force` пропускає лише цю перевірку, для локального експерименту.

Фіча, яку так прибрати не можна (її злито, або на її таблиці будується пізніша міграція), лишається, а її таблицю прибирає нова міграція з `DROP TABLE`: видаліть код і реєстрації вручну, `make db-generate ARGS="--name drop_<table>"` і перевірте записаний `DROP TABLE`.

Потім команда застосовує план: спершу правки файлів, тоді видалення. Якщо крок не вдався посередині (помилка файлової системи), кожен уже зроблений крок скасовується: змінені файли отримують свій текст назад, видалені файли й папки записуються знову. Це стосується помилок, а не перерваного процесу (Ctrl+C, падіння, вимкнення живлення): тоді перевірте `git status` і `git diff`, поверніть дерево через `git checkout` / `git clean` для шляхів фічі або запустіть команду знову. План, відкат і перевірку дрейфу генератор ділить з операціями над модулями: [`scripts/change-plan.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/change-plan.mjs) ([Маніфести модулів](/backend/modules)).

Перевірка злиття читає локальні refs: спершу `git fetch`. Без `origin/dev`/`origin/main` або з fetch, старшим за добу, команда друкує попередження. Локальна база, що застосувала міграцію, зберігає таблицю: видаліть її самі.

## Тести

`scripts/gen-resource.test.mjs` (частина `make check` через `pnpm test:scripts`) генерує фічу в тимчасову копію файлів, які змінює генератор: назви й відхилені назви (назва в коментарі, як `NoteId` в `ids.ts`, нічого не займає), файли, позначки й реєстрації, те, що жоден index `shared` не змінюється, що контракт під час виконання імпортує лише хелпер контракту, те, що `--remove` повертає кожен змінений файл байт у байт, ніколи не чіпає написаної вручну фічі (`notifications`, `mfa --singular mf`, `websocket --singular ws`), доданого вручну файлу, зміненого вручну файлу, таблиці чи міграції — `migration.sql` або `snapshot.json` (без `--force-edits`), зміненого вручну рядка реєстрації (дерево лишається байт у байт), фічі, яку ще імпортують чи на яку посилаються ззовні, фічі, закоміченої в `dev`, чи міграції, на якій будується пізніша (дві фічі: старша відмовляється, новіша, потім старша — обидві видаляються); що збій на будь-якому кроці видалення скасовується; що пару на кшталт `demo-1items --singular demo1items` відхилено; а також відкат невдалого запуску. Замінник drizzle-kit пише зчеплені знімки «папка на міграцію»: перевірка дрейфу відхиляє зміну схеми без міграції, а міграцію, що несе іншу таблицю, прибирає. Тест перевіряє, що згенеровані `UPDATE` і `DELETE` називають `revision` поряд з id і власником, що контракти її несуть і що сервіс відрізняє `409` від `404`. Два мутанти [`scripts/mutants/catalogue.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/mutants/catalogue.mjs) (`revision-generated-update`, `revision-generated-delete`) прибирають умову з шаблону; `pnpm mutants` генерує з нього ресурс і запускає згенерований PG-тест, який має впасти ([docs/quality/mutants.md](https://github.com/Blazheiko/vibe-template/blob/main/docs/quality/mutants.md)). Справжній drizzle-kit і згенерований код перевіряє приймальний прогін: `pnpm gen:resource demo-items && make check`, потім `pnpm gen:resource --remove demo-items && make check`, обидва зелені.
