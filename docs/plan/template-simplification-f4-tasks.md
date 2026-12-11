# Ф4: модулі й профілі — task list

**Статус:** перший зріз завершено (2026-12-10): feat-398…403; другий зріз (`oauth`, `push`) завершено 2026-12-10: feat-405…407; третій зріз (`sentry`, `pwa`, `themes`, стискання міграцій, template repository) завершено 2026-12-10: feat-408…413 (репозиторій позначено як GitHub template repository); виправлення після рев'ю Ф4 завершено 2026-12-10: feat-414…416. **Ф4 завершено.** Nightly-перевірка профілів —
`profiles.yml` (посилання на ручні прогони — у розділі «Ф4» плану). Зареєстровано 2026-12-09. План і обґрунтування — розділ «Ф4» у
[`template-simplification-plan.md`](./template-simplification-plan.md); тут лише порядок робіт і
критерії готовності. Рядки — у `feature_list.json`. Шляхи й кількості — на момент написання, шукати за
змістом.

Обсяг — **перший зріз**: модулі `ai` + `support`, профілі `base` / `full`, `new-project`,
`template:add`. OAuth, push, решта модулів, стискання міграцій і GitHub template repository — у
розділі «Після першого зрізу».

**Порядок відрізняється від кроків плану:** межу `ai` / `support` у коді й розділення міграцій
зроблено **до** маніфесту (кроки 2 → 1 плану). Механізм `strip` / `add` нема на чому перевірити, поки
жоден модуль не має межі; а межа модуля без механізму вже корисна сама по собі.

## Стан на 2026-12-09

- **`ai`:** `app/features/prompts`, `app/features/llm-usage`, `app/services/ai` (адаптери,
  `ai-provider`, облік використання), `config/ai.ts`; таблиці `llm_system_prompts`,
  `llm_text_usage`; задача `llm-prompt-retention`; сід `db/seed/prompts.ts`; старт
  `promptService.load()` в `src/index.ts`; контракт `shared/src/contracts/prompts.ts`.
- **`support`:** `app/features/support` (HTTP + `ws-routes`), `config/support.ts`; таблиці
  `support_knowledge_base`, `support_chat_history` (колонка `embedding vector(1536)`); контракти
  `support.ts`, `knowledge-base.ts`; фронтенд `useSupportChat`, `useKnowledgeBaseInit`,
  `admin/KnowledgeBaseArticleForm.vue`, пункти меню. Залежить від `ai` (`services/ai`).
- **Реєстрація:** `app/routes/http-routes.ts` (`llmUsageRoutes`, `promptRoutes`, `supportRoutes`),
  `app/routes/ws-routes.ts` (`supportWsRoutes`), `app/scheduler/jobs/index.ts`,
  `db/seed/run-seed.ts` + `drizzle-seed-store.ts`, `src/index.ts`.
- **Міграції, що торкаються таблиць модулів** (10 із 22): `20261017193054_init`,
  `…_llm_usage_nullable`, `…_support_client_message_id`, `…_llm_usage_prompt_hash`,
  `…_llm_usage_set_null_support_history_index`, `…_kb_content_version`, `…_llm_usage_status`,
  `…_llm_usage_prompt_text_idx`, `…_llm_prompt_revision`, `…_user_role_staff_roles`.
- **pgvector у базі:** `db/create-database.ts`, `test-support/pg-global-setup.ts`,
  `database/harness.pg.test.ts`; образ `pgvector/pgvector:pg16` у `docker-compose.yml`, `ci.yml`,
  `e2e-extra.yml`, `pg-tests.yml`, `docker-compose-prod*.yml`; лендинг
  (`packages/landing/src/content/*.ts`).

## feat-398. Межа `ai` / `support` у коді

Залежності: —. Поведінка застосунку не змінюється, файли модулів не видаляються.

- [x] Іменовані якорі в точках реєстрації (`// @module-slot routes`, `ws-routes`, `jobs`, `seed`,
      `startup`, фронтенд: `router`, `menu`, `admin-pages`); кожен модуль підключається одним
      рядком (або блоком) у кожному слоті.
- [x] `promptService.load()` у `src/index.ts` → startup-хук модуля `ai`, викликаний зі слоту.
- [x] `llm-prompt-retention` → реєструється модулем `ai` у слоті `jobs`.
- [x] Сід промптів (`db/seed/prompts.ts`, `llmSystemPrompts` у `drizzle-seed-store.ts`,
      `SEED_PROMPTS` у `run-seed.ts`) → сід модуля `ai` у слоті `seed`; ідемпотентність
      (`onConflictDoNothing` за `type`) під тестом.
- [x] Маршрути `prompts`, `llm-usage`, `support` (HTTP і WS) — через слоти.
- [x] Фронтенд: маршрути, меню, адмін-сторінки KB/промптів/використання LLM — через слоти.
- [x] Перевірка межі: базовий код не імпортує модулі `ai` / `support`. Виняток — точки складання
      (файли зі слотами: `http-routes.ts`, `ws-routes.ts`, `scheduler/jobs/index.ts`, сід,
      `src/index.ts`, фронтенд-роутер, меню, адмін-сторінки), і лише публічний вхід модуля
      (`index.ts` модуля). Перелік точок складання — явний список у правилі, не шаблон шляху.
      `support` імпортує з `ai` лише публічний вхід. Правило — у `layering.spec.ts` або ESLint.
- [x] Інвентар файлів кожного модуля (бекенд, фронтенд, `shared`, тести, документація обох
      локалей, env-змінні з `.env.example`, залежності пакетів) — чернетка майбутнього маніфесту:
      [`template-simplification-f4-inventory.md`](./template-simplification-f4-inventory.md).

**Готово:** `make check` чистий; `make test-pg` / `make test-redis` (виконано / пропущено);
`pnpm --filter frontend test:e2e`; правило межі червоніє на навмисному імпорті з базового коду.

## feat-399. pgvector з бази, розділення міграцій `ai` / `support`

Залежності: feat-398.

- [x] ADR: одноразове переписування застосованих міграцій (виняток із правила AGENTS.md;
      продакшну немає); що робити з локальними БД, які застосували старий ланцюжок
      (`db:reset`).
- [x] Увесь DDL таблиць `ai` і `support` з 10 міграцій вище переноситься в міграції модулів
      (по одній на модуль, у кінці ланцюжка); базові міграції їх більше не містять. Окремо
      розібрати `…_user_role_staff_roles`: що в ній стосується `llm_*`.
- [x] Власний SQL модуля `support` окремим файлом: DO-блок, потім
      `CREATE EXTENSION IF NOT EXISTS vector`. Матриця очікуваних результатів (та сама, що в
      `template:add` для `external`): **(1)** `vector` немає в `pg_available_extensions` → помилка
      з підказкою «на сервері немає розширення»; **(2)** розширення доступне, не встановлене в БД,
      роль не має права встановити → помилка з підказкою, що попросити в адміністратора БД;
      **(3)** `vector` уже встановлено в БД або роль може встановити → міграція проходить.
- [x] `db:create` і `pg-global-setup.ts` не виконують `CREATE EXTENSION`; перевірка розширення з
      `harness.pg.test.ts` → PG-тест модуля `support`.
- [x] `POSTGRES_IMAGE` у `docker-compose.yml`, prod-compose, CI-workflows і `.env.example`
      (у шаблоні — `pgvector/pgvector:pg16`, бо шаблон = `full`); `verify-compose*.mjs` знають
      змінну.
- [x] Перевірити, що `pgvector/pgvector:pg16` відкриває том даних `postgres:16` (перехід образу з
      тим самим томом).
- [x] Документація: `documentation/backend/database.md`, `ai.md`, `configuration.md`,
      `deployment.md` (обидві локалі).

**Готово:** схема чистої БД після нового ланцюжка збігається зі схемою до змін (дамп схеми
порівняно, включно з тригером `audit_events_no_update`); migration drift чистий; `make test-pg`
(виконано / пропущено); PG-тест міграції модуля `support` покриває всі три випадки матриці
(випадок 1 — на `postgres:16`; випадок 2 — роль без права встановлення на образі pgvector;
випадок 3 — суперкористувач і вже встановлене розширення);
`make check`; `pnpm docs:build && pnpm docs:verify`; зміни workflows запущено вручну
(`gh workflow run … --ref <branch>`), посилання в `progress.md`.

## feat-400. Маніфест, профілі, механізм `strip` / `add`

Залежності: feat-399.

- [x] Спільний механізм плану змін, винесений із `scripts/gen-resource.mjs`: побудова плану без
      змін, перевірка дрейфу, застосування з відкатом на збої, повідомлення про ручне відновлення.
      `gen:resource` переходить на нього без зміни поведінки (його тести зелені).
- [x] Формат маніфесту (`modules/<name>/module.*`): файли, слоти реєстрації, env, залежності
      пакетів, власний SQL, вимоги до інфраструктури, `requires`.
- [x] Маніфести `ai` і `support` (`support.requires = ["ai"]`) з інвентарю feat-398.
- [x] `modules/profiles.*`: `base: []`, `full: [ai, support]` (решта модулів ще не виділена й лишається
      в обох профілях). Це єдине місце переліку модулів профілю: його читає лише `new-project`.
- [x] Операції над деревом (без БД): видалення модуля й додавання модуля з джерела; перевірка
      `requires` в обидва боки; перевірки сумісності до запису (якорі, зайняті файли).
- [x] Перевірка маніфесту в `make check`: кожен файл модуля належить рівно одному маніфесту,
      кожен слот, названий маніфестом, існує.

**Готово:** у тимчасовій копії `strip X && add X` повертає код і реєстрації байт у байт для `ai`,
`support` і обох разом; `add support` без `ai` зупиняється до змін; видалення `ai` за наявного
`support` зупиняється; примусовий збій посеред застосування лишає дерево без змін; `make check`.

## feat-401. `make new-project NAME=… PROFILE=base|full`

Залежності: feat-400.

- [x] Створює проєкт в окремому каталозі; вихідний checkout не змінюється (перевірка: `git status`
      шаблону чистий після запуску й повторного запуску).
- [x] Застосовує профіль: видаляє модулі й формує узгоджений ланцюжок міграцій і snapshots
      (`prevIds`) для профілю; migration drift проєкту чистий.
- [x] `.template.json`: репозиторій + SHA / тег шаблону, встановлені модулі,
      `postgres: compose | external` (за замовчуванням `compose`). Після створення це єдине
      джерело складу проєкту для `template:add` (окремого `template:strip` у проєкті в першому
      зрізі немає: видалення — лише всередині `new-project`); файл профілів у проєкт не
      копіюється.
- [x] `POSTGRES_IMAGE` за фактичним складом (`base` → `postgres:16`).
- [x] Лендинг: згадка pgvector (`packages/landing/src/content/*.ts`) — частина модуля `support`;
      у `base` її немає, у `full` вона є в усіх наявних локалях (зараз `uk`, `en`, `pl`).
- [x] Перейменування: пакети, заголовки, manifest, теги образів, compose project, `APP_NAME`,
      конфігурація VitePress, URL документації й репозиторію. Правило — перелік «згадок шаблону» і
      винятки (атрибуція, історичні посилання) — записати в документації команди; перевірка —
      пошук старої назви й адрес у конфігурації, збірці й зібраній документації.
- [x] Порожній `feature_list.json`, згенеровані секрети в `.env`.
- [x] Рішення про Git-історію: створювати за прапорцем (і перевіряти) або явно поза прийманням.
      Рішення: прапорець `--git` (один коміт усього дерева, `.env` поза ним), перевіряється в
      тесті й у прийманні.
- [x] Документація «Новий проєкт» (обидві локалі) + target у `Makefile` з `## description`.

Реалізація: [`scripts/new-project.mjs`](../../scripts/new-project.mjs), сторінка
[`guide/new-project.md`](../../documentation/guide/new-project.md). Щоб `base` був робочим
застосунком: таблиці модулів — у `database/modules/<name>.ts` (drizzle-kit читає їх поруч зі
`schema.ts`), relations модулів прибрано (їх не читав жоден запит), базові тести, що перелічують увесь
застосунок, не чекають відсутніх модулів; поле маніфесту `edits` (pgvector на лендингу).

**Готово** — наскрізний прогін: `make new-project NAME=acme PROFILE=base` в окремий каталог →
`postgres:16` → `db:create` → `db:migrate` → `db:seed --demo` → старт → вхід демо-адміна з MFA →
відкрито захищений адмінський маршрут. У `base`: `vector` немає в `pg_extension`, маршрутів `ai` /
`support` немає, `make check` і `make test-pg` (виконано / пропущено) зелені. Те саме для
`PROFILE=full` на образі pgvector, міграції й реєстрація модулів працюють. Перевірка назв чиста.
Лендинг: у `base` пошук `pgvector` у `packages/landing/src` і зібраному лендингу порожній; у `full`
згадка є в кожній локалі з `packages/landing/src/content/`.

## feat-402. `pnpm template:add <module…>` у згенерованому проєкті

Залежності: feat-401.

- [x] Джерело модуля — версія шаблону з `.template.json` (не поточний `dev`); встановлені модулі —
      теж лише з `.template.json`, файл профілів команда не читає.
- [x] Перевірки до запису: якорі, зайняті файли, `requires`, перевірка дрейфу; для `external` —
      pgvector через підключення до БД за матрицею feat-399 (1, 2 — зупинка до змін; 3 — запис
      продовжується).
- [x] Нова міграція модуля з поточною позначкою часу в кінці ланцюжка: таблиці зі схеми модуля +
      власний SQL. Наявні міграції не змінюються. БД команда не чіпає.
- [x] Один план запису: файли обох модулів, міграція, `.env.example`, `.env` (лише `POSTGRES_IMAGE`
      та env модуля, решта значень недоторкана), `.template.json`; відкат на збої.
- [x] Повідомлення після успіху залежить від `postgres` у `.template.json`: для `compose` —
      перестворити сервіс PostgreSQL (`make services-up`), потім `db:migrate` і `db:seed`; для
      `external` — лише `db:migrate` і `db:seed` (образ і сервіс команда не чіпає).
- [x] Документація команди (обидві локалі), зокрема вимога pgvector для керованої БД.

Реалізація: [`scripts/template-add.mjs`](../../scripts/template-add.mjs) (спільне з `new-project` —
[`scripts/template-project.mjs`](../../scripts/template-project.mjs): правило перейменування, env, образ
PostgreSQL), сторінка [`guide/template-add.md`](../../documentation/guide/template-add.md). Джерело —
коміт із `.template.json` (`--from <checkout>` або `git fetch` з `template.repository`), перейменований
за правилом проєкту (`project` у `.template.json`); міграція — по одній на модуль (`<час>_<name>_module`),
згенерована drizzle-kit у тимчасовій копії `packages/backend/src`.

**Готово:** у проєкті `base` на `postgres:16` з уже створеним демо-адміном: `template:add support`
зупиняється на `requires`; `template:add ai support` змінює лише файли → сервіс перестворено з тим
самим томом на образі з `.env` → демо-адмін зберігся → `db:migrate` → `db:seed` створює промпти,
повторний `db:seed` без дублікатів → старт: `promptService.load()` читає промпти, маршрути `ai` /
`support` відповідають, тести модулів зелені. **Еквівалентність схеми:** дамп схеми цієї БД
(`base` + `add ai support` + `db:migrate`) збігається з дампом свіжої БД проєкту `PROFILE=full`
(таблиці, індекси, обмеження, розширення, тригери; порядок колонок і назви міграцій не
порівнюються). Для `external` — уся матриця pgvector: випадки 1 і 2 зупиняють команду до змін
(дерево й `.template.json` без змін), випадок 3 — запис виконано, `db:migrate` проходить.
Примусовий збій посеред `add` лишає дерево без змін.

## feat-403. Nightly-перевірка профілів

Залежності: feat-402.

- [x] Workflow (nightly + ручний запуск): наскрізні прогони feat-401 для `base` і `full` і
      сценарій `add` feat-402, кожен на своєму образі PostgreSQL. Workflow не містить переліку
      модулів: лише `new-project PROFILE=base|full` і `template:add` у згенерованому проєкті.
- [x] У прогонах: порівняння схем `full` проти `base + add ai support` (feat-402); матриця pgvector
      (три випадки) для міграції модуля і для `add` з `external`; перевірка лендингу (feat-401).
- [x] Workflow запущено вручну на гілці, включно зі сценаріями відмови (`requires`, pgvector);
      посилання на прогони — у `progress.md` і PR.
- [x] Відмітка в плані: перший зріз Ф4 завершено, посилання на прогони.

Реалізація: [`.github/workflows/profiles.yml`](../../.github/workflows/profiles.yml) (jobs `base`, `full`,
`base + template:add`), кроки — [`.github/scripts/profiles.sh`](../../.github/scripts/profiles.sh) (працює й
локально), вхід демо-адміна з MFA — `profile-sign-in.mjs`, каталог схеми — `schema-catalog.sql`. Склад модулів
і образ PostgreSQL читаються зі згенерованих проєктів; `add` додає модулі `full`, яких немає в `base`. Workflow і
його скрипти — лише в шаблоні (`TEMPLATE_ONLY` у `new-project`). `check-cold-start` у проєктах — окремий
неблокувальний крок: на раннерах GitHub бюджет `/login` перевищено й на `dev` (поза feat-403).

**Готово:** обидва профілі, сценарій `add`, порівняння схем і всі три випадки pgvector зелені в
ручному прогоні workflow.

## Другий зріз: `oauth` і `push`

Зареєстровано 2026-12-10: feat-405…407. Модель та сама, що в першому зрізі: маніфест, слоти, таблиці
модуля поза базовим ланцюжком міграцій, `full` = усі модулі, `base` = жодного.

**Рішення про базу без модулів.** База викликає **порти**: списки в базових точках складання, у
які модуль додає свій запис рядком у слоті (`// @module-slot <назва>`), як маршрути й задачі. Без
зареєстрованого модуля поведінка — поведінка бази: немає OAuth-входу й прив'язок, сповіщення
зберігаються, сигналізуються в WebSocket і не пушаться. Гарантії безпеки не змінюються: сесії, CSRF,
ліміти (маршрути модуля зберігають групу, middleware і ліміт), політика MFA персоналу,
«не видалити останній спосіб входу» (порт рахує способи входу модуля під тим самим блокуванням рядка).

У базі лишаються (поле маніфесту `inBase`, як для `ai` / `support`): контракти, схеми й відповіді
`shared`, дії аудиту (`auth.oauth.linked`, `auth.account.claimed` з полями `oauthRemoved` /
`pushSubscriptionsRemoved`), значення `oauth` як першого фактора сесії (`shared/mfa`, список сесій,
сповіщення про новий вхід), назви провайдерів (`oauth-provider-titles.ts`,
`oauth-provider-label.ts`), тексти локалей, канал `push` у налаштуваннях сповіщень (`shared`),
обробник `push` у service worker (майбутній модуль `pwa`), поле `pushEndpoint` тіла logout.

## feat-405. Порти бази для `oauth` і `push`

Залежності: feat-404. Поведінка застосунку не змінюється, файли не переносяться: порти
наповнюються з наявних фіч `oauth` і `push-subscriptions`.

- [x] Бекенд: точка складання портів з якорями `// @module-imports` / `// @module-slot ports`
      (явний список у `layering.spec.ts`); тип запису модуля — необов'язкові поля:
    - **очищення при claim** (`account-claim-service`): видалити дані модуля користувача в
      транзакції claim і повернути свою частину `ClaimEffects`; база заповнює решту значеннями
      «нічого не видалено»;
    - **таблиці одноразових токенів**: `ALL_TOKEN_REPOSITORIES` (claim) і `TABLES`
      (`auth-token-cleanup-service`) — базові таблиці + таблиці модулів;
    - **способи входу**: скільки інших способів входу має акаунт (`signInCapability`, під
      блокуванням рядка, з урахуванням змін, які перевіряє модуль), які провайдери прив'язані
      (`announcePasswordReset`), завершення відкладеної прив'язки на другому кроці MFA
      (`createPendingLink` у `mfa-sign-in-service`);
    - **вихід**: дія модуля з тілом logout після того, як сесію справді завершено (видалення
      push-запису за `pushEndpoint`);
    - **канали доставки сповіщень** (`notification-service`): крок 4 викликає зареєстровані
      канали; без каналів налаштування push не читаються.
- [x] `TokenTable` у `token-repository.ts` не перелічує таблиць модулів (структурний тип таблиці
      токенів).
- [x] Маршрути `GET /auth/sign-in-methods` і `DELETE …` (лише OAuth-прив'язки) — у фічі `oauth`,
      окремою групою з тими самими middleware (`session_web`, `csrf_guard`) і лімітом 10/хв на
      маршрут; `signInMethodsService.unlink` — там само.
- [x] Перевірка конфігурації push (`validate-runtime-config.ts`) — перенесено й зроблено у feat-407:
      слот `config` бере лише вхід модуля (`app/modules/<m>/config.ts`), а модуля `push` тоді ще не було.
- [x] Фронтенд: точки складання й слоти — розділи сторінки акаунта (`account-sections`:
      `sign-in-methods`, `push`), кнопки входу через провайдера у формах входу й реєстрації
      (`sign-in-options`), хуки сесії (`session-hooks`: старт сесії в `App.vue` — завантаження
      push-підписок; endpoint для тіла logout і відписка браузера після виходу); канал `push`
      у налаштуваннях сповіщень показується, лише коли його дає модуль. Явний список у
      `module-boundary.spec.ts`.
- [x] Тести портів: без зареєстрованих записів — поведінка бази (claim без OAuth / push, logout
      без push, сповіщення без push, `signInCapability` лише з паролем і passkey).

Реалізація: [`app/ports/`](../../packages/backend/src/app/ports/index.ts) (точка складання, слот `ports`;
`types.ts` — порти), `signInCapability` — у [`sign-in-capability.ts`](../../packages/backend/src/app/services/auth/sign-in-capability.ts)
(`removeLinks` замість `removeOAuthLinkId`); порти наповнюють `oauth-ports-service.ts` і `push-ports-service.ts` через
`index.ts` фіч. Фронтенд: слоти `session-hooks` (`useSessionLifecycle.ts`), `account-sign-in` / `account-settings`
(`account-sections.ts`), `sign-in-options`, `notification-channels`; тимчасові записи OAuth і push стоять під
якорями після блоків модулів (до feat-406 / feat-407). Тест бази без модулів — `app/ports/without-modules.spec.ts`.

**Готово:** `make check`; `make test-pg` / `make test-redis` (виконано / пропущено) — наявні тести
claim, logout, MFA-входу з прив'язкою, сповіщень, способів входу зелені без змін очікувань;
`pnpm --filter frontend test:e2e`.

## feat-406. Модуль `oauth`

Залежності: feat-405.

- [x] Код модуля: `app/modules/oauth/` (входи слотів `routes`, `ports`, `config`), фіча
      `features/oauth`, репозиторії `oauth-account` / `oauth-link-verification`, `config/oauth.ts`,
      таблиці `oauth_accounts`, `oauth_link_verifications` — у `database/modules/oauth.ts`;
      relations прибрано, якщо їх не читає жоден запит.
- [x] Міграції: DDL модуля прибрано з базових (`…_init`, `…_auth_token_expires_at_idx` — частково;
      `…_drop_oauth_tokens` — видалено; `…_oauth_link_verifications` — лише
      `password_reset_tokens.target_email`), сутності — зі snapshots; одна міграція модуля в кінці
      ланцюжка (`…_oauth_module`). Доповнення до ADR 0008: той самий одноразовий виняток, що робити
      з локальними БД.
- [x] Фронтенд: `src/modules/oauth/` (кнопки провайдерів, `useOAuthProviders`, сторінка
      `/oauth/link/confirm`, розділ «Способи входу»), записи в слотах.
- [x] Маніфест `modules/oauth/module.json` (файли, слоти, env `GOOGLE_*`, `FACEBOOK_*`,
      `GITHUB_*`, `GITLAB_*`, `OAUTH_FRONTEND_*`, правки `.env.prod.example`, документація
      `backend/oauth.md` обох локалей, `inBase`); `full` += `oauth`; `MODULE_CONTRACTS` тестів.
- [x] `profiles.sh` / `profile-sign-in.mjs`: проба модуля (`GET /auth/oauth/providers`: 200 у
      `full`, 404 у `base`); `template:add oauth` у сценарії `add` (його бере різниця профілів).
- [x] Документація: `backend/modules.md`, `guide/new-project.md`, `guide/template-add.md`,
      `backend/oauth.md`, `backend/auth.md` (обидві локалі).

Реалізація: [`modules/oauth/module.json`](../../modules/oauth/module.json); входи `app/modules/oauth/` (`routes`,
`ports`; слоту `config` модуль не потребує: `config/oauth.ts` перевірок старту не має), репозиторії —
`app/repositories/oauth/` (слот `repositories`), фронтенд — `src/modules/oauth/` (слоти `router`, `sign-in-options`,
`account-sign-in`; розділ акаунта — лінивий компонент, бюджет `/login` не змінюється). Міграція модуля —
`20261210105340_oauth_module`; доповнення ADR 0008 від 2026-12-10. Базові тести, що проходили через OAuth: випадки
перенесено в тести модуля (`oauth-audit.pg.test.ts`, `oauth-session-store.redis.test.ts`, `oauth-link-cleanup.pg.test.ts`,
`oauth-id-inputs.spec.ts`, фронтенд `src/modules/oauth/__tests__/`), а там, де OAuth — лише засіб у великому HTTP-тесті,
випадок визначається лише з модулем (`itWithModule` у `test-support/modules.ts`: без модуля його немає, а не
пропущено). Юніт-тести claim і скидання пароля беруть порти з `test-support/fake-module-ports.ts`.

**Готово:** `make check`; `make test-pg` / `make test-redis` (виконано / пропущено); `pnpm
--filter frontend test:e2e`; схема чистої БД після нового ланцюжка збігається зі схемою до змін
(дамп схеми); `strip oauth && add oauth` у копії — байт у байт; `pnpm docs:build && pnpm
docs:verify`; ручний прогін `profiles.yml` на гілці зелений (посилання); вручну: `new-project`
`base` — входу через провайдера, розділу «Способи входу» й маршрутів `/auth/oauth/*` немає, вхід
демо-адміна з MFA працює; `full` — є.

## feat-407. Модуль `push`

Залежності: feat-406.

- [x] Код модуля: `app/modules/push/` (входи `routes`, `ports`, `config`), фіча
      `features/push-subscriptions`, `config/push.ts`, `scripts/generate-vapid-keys.ts` і його
      script, залежність `web-push`; таблиці `push_subscriptions`, `push_notifications_log`, enum
      `push_notification_status` — у `database/modules/push.ts`.
- [x] Міграції: DDL модуля прибрано з `…_init` і `…_notification_center` (частково), сутності — зі
      snapshots; міграція `…_push_module` у кінці ланцюжка; доповнення до ADR 0008.
- [x] Фронтенд: `src/modules/push/` (`stores/push.ts`, `utils/push-device.ts`,
      `AccountPushSettings.vue`), записи в слотах (`account-sections`, `session-start`, `sign-out`,
      `session-reset`, канал налаштувань).
- [x] Маніфест `modules/push/module.json` (env `VAPID_*`, `PUSH_*`, документація
      `backend/web-push-notification.md` обох локалей, `inBase`); `full` += `push`; проба
      модуля в `profiles.sh` (`GET /push-subscriptions/vapid-public-key`).
- [x] Документація: `backend/modules.md`, `backend/notifications.md`, `guide/new-project.md`,
      `guide/template-add.md` (обидві локалі).

Реалізація: [`modules/push/module.json`](../../modules/push/module.json); входи `app/modules/push/` (`routes`,
`ports`, `config` — перевірка конфігурації push, перенесена з feat-405), фронтенд — `src/modules/push/` (слоти
`session-hooks`, `session-reset`, `account-settings`, `notification-channels`; розділ акаунта — лінивий компонент).
`scripts/env-file.ts` — частина модуля (його читає лише `generate-vapid-keys.ts`). Міграція модуля —
`20261210121522_push_module`; доповнення ADR 0008. `useSessionLifecycle` бере модулі аргументом у тесті (без
аргументу — слоти), тож базовий spec не залежить від встановлених модулів. Знайдено й виправлено: налаштування
сповіщень фільтрували канали лише при завантаженні, а не у відповіді на зміну.

**Готово:** як у feat-406, для `push`; додатково в `base` сповіщення зберігаються й приходять у
WebSocket без push, розділу push на сторінці акаунта немає; ручний прогін `profiles.yml` (`base`,
`full`, `base + template:add` з `ai support oauth push`) зелений, посилання в PR.

## Третій зріз: `sentry`, `pwa`, `themes`, стискання міграцій, GitHub template repository

Зареєстровано 2026-12-10: feat-408…413. Модель та сама: маніфест, слоти, `full` = усі модулі
(`ai`, `support`, `oauth`, `push`, `sentry`, `pwa`, `themes`), `base` = жодного. Спершу порти бази
без зміни поведінки шаблону (feat-408), потім по модулю на фічу, потім стискання міграцій і
підготовка template repository.

**Рішення про базу без модулів.**

- **Звіти про помилки (`sentry`).** База звітує через **порт звітування**: бекенд —
  `app/services/observability/error-reporter.ts`, фронтенд — `utils/error-reporter.ts`, обидва зі
  слотом `error-reporters`. Без модуля помилки лише логуються (бекенд — pino, як зараз без
  `SENTRY_DSN`; фронтенд — нічого не надсилається, SDK не вантажиться, як зараз з
  `VITE_SENTRY_ENABLED=false`). Логер, планувальник, валідація відповідей, завершення процесу,
  `main.ts`, стор користувача й WebSocket викликають порт, а не `sentryService`. Ранній імпорт
  інструментування бекенду (`sentry-bootstrap`) — слот `bootstrap` першим рядком `src/index.ts`.
  Поля логу `sentrySkip` / `sentryCapture` (що порт пропускає чи надсилає повідомленням) і
  `CSP_SENTRY_ORIGIN` лишаються базовими (`inBase`): перейменування зачепило б десятки базових
  файлів без зміни поведінки.
- **PWA (`pwa`).** Модуль — service worker (кеш збірки, офлайн-старт, оновлення з банером
  «доступна нова версія», власний конфіг збірки `vite.sw.config.ts`, `tsconfig.sw.json`) і кнопка
  встановлення в меню (`pwa-install`, `AppleInstallDialog`). Старт у `main.ts` — слот `app-start`;
  пункт меню — слот компонентів меню. Без модуля застосунок — звичайний SPA: service worker не
  реєструється, кнопки встановлення немає; нову збірку підхоплює наявне відновлення після
  невдалого завантаження чанка (`preload-recovery`). `manifest.json`, іконки, splash і PWA-мета в
  `index.html` лишаються в базі (`inBase`): це брендинг (favicon, `og:image`, кольори теми), а не
  поведінка; `app-type` (`web` / `pwa` у WebSocket і адмінці) — теж база.
  **`push` вимагає `pwa`** (`requires: ["pwa"]`): підписка бере `navigator.serviceWorker.ready`, а
  push приходить у service worker. Обробники `push` / `notificationclick` лишаються у файлі service
  worker модуля `pwa` (без підписок вони не спрацьовують), а не слотом `push` у файлі `pwa`: `add pwa`
  копіює файли з шаблону `full`, тож рядок `push` у файлі `pwa` прийшов би разом із ним.
- **Палітри (`themes`).** У базі — палітра за замовчуванням (`DEFAULT_COLOR_THEME`, `ocean`);
  модуль додає решту (`mint`, `lavender`, `rose`, `sunset`, `monochrome`): їхні правила CSS і записи
  в списку доступних палітр фронтенду (слот `palettes`). Каталог `COLOR_THEMES` у `shared`, `CHECK`
  колонки `color_theme` і назви палітр у локалях лишаються базовими (`inBase`, як канал `push`):
  без модуля збережена недоступна палітра показується як палітра за замовчуванням (стор і
  `theme-boot` ставлять у `data-theme` лише палітру, яку застосунок малює), а вибір палітри на
  сторінці акаунта прихований, коли доступна лише одна.
- **Картка підтримки на дашборді** — слот карток дашборду, запис дає `support`: у `base` немає
  картки, що веде на 404 (залишок першого зрізу).

**Стискання міграцій — у самому шаблоні**, а не кроком `new-project` (уточнення кроку 5 плану,
2026-12-10): продакшну немає, тож базовий ланцюжок (13 міграцій) стискається один раз в одну
`…_init`; міграції модулів лишаються окремими й прибираються `strip` як зараз. `new-project` і
`template:add` отримують стислий ланцюжок без власного кроку стискання. Той самий одноразовий
виняток із правила «застосовані міграції не редагуються» — доповнення до ADR 0008.

## feat-408. Порти бази для `sentry`, `pwa`, `themes`

Залежності: feat-407. Поведінка шаблону (`full`) не змінюється, файли модулів не переносяться:
порти наповнюються з наявного коду.

- [x] Бекенд: порт звітування `app/services/observability/error-reporter.ts` (`captureException`,
      `captureMessage`, `flush`; слот `error-reporters`); логер, `scheduler.ts`,
      `validate-response.ts`, `src/index.ts` (завершення, `uncaughtException`) викликають порт;
      слот `bootstrap` у `src/index.ts`. Явний список у `layering.spec.ts`.
- [x] Фронтенд: порт звітування `utils/error-reporter.ts` (`init`, `captureException`,
      `captureMessage`, `setUser`; слот `error-reporters`); `main.ts`, `stores/user.ts`,
      `useWebSocketConnection`, звіт про невалідний payload — через порт.
- [x] Фронтенд: слот `app-start` у `main.ts` (старт service worker і відстеження встановлення),
      слот пунктів меню-дій (кнопка встановлення разом із `AppleInstallDialog` — один компонент
      запису), слот `palettes` (список доступних палітр) з фолбеком на палітру за замовчуванням у
      сторі й `theme-boot`; вибір палітри прихований при одній палітрі.
- [x] Слот карток дашборду (`dashboard-cards`), картка підтримки — запис `support`.
- [x] `profile-sign-in.mjs`: проба модуля може перевіряти збірку фронтенду (файл або фрагмент у
      `dist`), не лише маршрут бекенду — для модулів без маршрутів.
- [x] Тести портів: без записів — поведінка бази (помилки лише в лог, SDK не вантажиться;
      без старту service worker; одна палітра, збережена інша — за замовчуванням).

Реалізація: бекенд — [`error-reporter.ts`](../../packages/backend/src/app/services/observability/error-reporter.ts)
(`createErrorReporter` над записами слоту; потік логера `reportStream`, планувальник бере `reporter`), слот
`bootstrap` у `src/index.ts`; фронтенд — [`utils/error-reporter.ts`](../../packages/frontend/src/utils/error-reporter.ts)
(старт e2e-помилки першого монтування — у `init` репортера Sentry), `utils/ws-validation-report.ts` (було
`sentry-payload-summary.ts`), слот `app-start` у `main.ts` (тимчасовий запис — `utils/pwa-start.ts`), `menu-actions`
у `menu-items.ts` (дія — пункт, доступність, клік, оверлей; `usePwaMenuAction`), `palettes` у `utils/palettes.ts`
(`drawnPalette` у сторі й `theme-boot`; правил CSS змінювати не треба: збережена недоступна палітра не доходить до
`data-theme`), `dashboard-cards` у `components/dashboard/dashboard-cards.ts`. Тимчасові записи `sentry`, `pwa`, `themes`
стоять під якорями до feat-409…411. Проба збірки — `{ build, text? }` у `profile-sign-in.mjs`.

**Готово:** `make check`; `make test-pg` / `make test-redis` (виконано / пропущено); `pnpm
--filter frontend test:e2e` (Chromium); `pnpm docs:build && pnpm docs:verify`; `strip support &&
add support` байт у байт з новим слотом.

## feat-409. Модуль `sentry`

Залежності: feat-408.

- [x] Бекенд: `app/modules/sentry/` (входи `error-reporters`, `bootstrap`, `config`),
      `sentry-service`, `sentry-bootstrap`, `config/sentry.ts`, тести; залежність `@sentry/node`.
- [x] Фронтенд: `src/modules/sentry/` (вхід слоту `error-reporters`), `sentry-service`,
      `sentry-sdk`, `sentry-replay`, `sentry-config`, тести, e2e `e2e/sentry/` і `sentry-off`;
      залежності `@sentry/vue` (та інші `@sentry/*`); проєкт `sentry` у `playwright.config.ts` і
      правило ESLint «Sentry лише в сервісі» — правками маніфесту.
- [x] Маніфест `modules/sentry/module.json`: env (`SENTRY_*` бекенду, `VITE_SENTRY_*` фронтенду —
      правкою, бо `env` одного файлу), правки `.env.prod.example` / `docker-compose-prod.yml`,
      документація `backend/observability.md` (розділ Sentry або сторінка модуля), `inBase`;
      `full` += `sentry`.
- [x] Проба в `profile-sign-in.mjs`: чанк SDK Sentry у збірці фронтенду є в `full`, немає в `base`.
- [x] Документація (uk + en): `backend/modules.md`, `backend/observability.md`,
      `backend/configuration.md`, `guide/new-project.md`, `guide/template-add.md`.

Реалізація: [`modules/sentry/module.json`](../../modules/sentry/module.json); бекенд — `app/modules/sentry/`
(`error-reporter.ts`, `bootstrap.ts` — колишній `src/sentry-bootstrap.ts`, `config.ts` — перевірка `SENTRY_*` переїхала
зі списку бази в слот `config`), `sentry-service.ts` і `config/sentry.ts` на своїх місцях; фронтенд — `src/modules/sentry/`
(вхід `error-reporters`; старт e2e-помилки першого монтування — у `init` репортера), утиліти `sentry-*` і e2e на своїх
місцях. Правки маніфесту: проєкт `sentry` і його збірка в `playwright.config.ts`, `VITE_SENTRY_*` у
`packages/frontend/.env.example`. `.env.prod.example`, `Dockerfile`, `docker-compose-prod.yml` (змінні збірки) — `inBase`:
на рядках `SENTRY_*` тримаються правки інших модулів. Модуль без таблиць не має міграції: `template:add` її не генерує й
записує маніфест (виправлено на шляху: маніфест такого модуля не записувався — знайшов ручний golden path). Проба —
чанк SDK у `dist/assets` (`sentry.javascript.`).

**Готово:** `make check`; `make test-pg` / `make test-redis` (виконано / пропущено); `pnpm
--filter frontend test:e2e` (Chromium, включно з проєктом `sentry`); `strip sentry && add sentry`
байт у байт; `pnpm docs:build && pnpm docs:verify`; ручний прогін `profiles.yml` зелений
(посилання); вручну: `base` — помилка сервера лише в лог, SDK у збірці немає; `full` — є.

## feat-410. Модуль `pwa`

Залежності: feat-409.

- [x] Код модуля: `src/modules/pwa/` (входи `app-start`, пункт меню), `service-worker.ts`,
      `sw-manager`, `sw-precache`, `sw-request-policy`, `pwa-install`, `apple-install`,
      `usePwaInstallButton`, `PwaInstallButton.vue`, `AppleInstallDialog.vue`, `vite.sw.config.ts`,
      `tsconfig.sw.json`, тести й e2e (`install-app-*`, `update-notification`, e2e-security
      service worker); script `build-sw` і його виклик у `build` — правками маніфесту, як і
      посилання `tsconfig.json` / `tsconfig.node.json`.
- [x] `push.requires = ["pwa"]` (див. рішення вище); `profiles.json` замкнений щодо `requires`.
- [x] Маніфест `modules/pwa/module.json`, `inBase` (`manifest.json`, іконки, splash, PWA-мета
      `index.html`, `app-type`, `/service-worker.js` у статичному сервері бекенду, банер оновлення в
      `App.vue` слухає подію шини); `full` += `pwa`.
- [x] Проба: `dist/service-worker.js` є в `full`, немає в `base`.
- [x] Документація (uk + en): `frontend/index.md` (PWA), `backend/modules.md`,
      `guide/new-project.md`, `guide/template-add.md`, `backend/web-push-notification.md`
      (`push` вимагає `pwa`).

Реалізація: [`modules/pwa/module.json`](../../modules/pwa/module.json); вхід `src/modules/pwa/index.ts`
(`pwaModuleStart` у `app-start`, `pwaModuleMenuActions` у `menu-actions`); service worker, утиліти, компоненти й тести
на своїх місцях, тест збірки worker — `src/modules/pwa/__tests__/sw-build.spec.ts` (з базових `vite-targets` /
`build-timestamp`). Правки маніфесту: `build-sw` у `build`, `tsconfig.sw.json` у `tsconfig.json`, typecheck
`e2e-stale-build`, набір `stale-build` у `e2e-extra.yml` проєкту (сам workflow шаблону не змінено). `MenuButton.spec.ts`
мокає дії меню, а не модуль. Проба — `dist/service-worker.js`.

**Готово:** як у feat-409, для `pwa`; додатково в `base` збірка без service worker, кнопки
встановлення немає; `template:add push` без `pwa` зупиняється й називає залежність.

## feat-411. Модуль `themes`

Залежності: feat-410.

- [x] Код модуля: `src/modules/themes/` (вхід слоту `palettes`), CSS додаткових палітр (світлий і
      темний режими) окремим файлом модуля; `vite.palette.ts` читає палітри з обох файлів.
- [x] Маніфест `modules/themes/module.json`, `inBase` (`COLOR_THEMES`, `CHECK` колонки
      `color_theme`, назви палітр у локалях, згадки палітр на лендингу — правками); `full` +=
      `themes`.
- [x] Проба: правило `[data-theme=mint]` у CSS збірки є в `full`, немає в `base`.
- [x] Тести палітр (`palette-consistency`, контраст e2e) — по палітрах, які є в дереві.
- [x] Документація (uk + en): `frontend/index.md` (палітри), `backend/modules.md`,
      `guide/new-project.md`, `guide/template-add.md`.

Реалізація: [`modules/themes/module.json`](../../modules/themes/module.json); вхід `src/modules/themes/index.ts`
(`themesModulePalettes` у слоті `palettes`, імпорт `palettes.css`). Правила палітр — `src/modules/themes/palettes.css`:
файл іде після `styles.css`, тож кожне темне правило знову задає темний `--surface-0` (тест у
`palette-consistency.spec.ts`). `vite.palette.ts` читає обидва файли (`readPaletteSources`, `drawn`, `paletteOf`);
`/theme-boot.js` не несе CSS модуля (плагін `theme-boot-no-css`). Тести, що перевіряють збережену палітру як дані,
мокають `utils/palettes`; поведінку без модуля — `state-palettes.spec.ts`. Проба — `[data-theme=mint]` у CSS збірки.

**Готово:** як у feat-409, для `themes`; додатково в `base` вибору палітри немає, профіль зі
збереженою додатковою палітрою показується в палітрі за замовчуванням.

## feat-412. Стискання базових міграцій

Залежності: feat-411.

- [x] 13 базових міграцій → одна `20261017193054_init` (назва теки лишається, щоб іти перед
      міграціями модулів): SQL і snapshot згенеровано `drizzle-kit generate` з базової схеми, плюс
      власний SQL поза snapshot (тригер `audit_events_no_update`); id snapshot — id останнього
      базового, тож `prevIds` міграцій модулів не змінюються.
- [x] Доповнення до ADR 0008: виняток, що робити з локальними БД (перестворити).
- [x] Приймання: каталог схеми (`schema-catalog.sql`) і `pg_dump --schema-only` чистої БД — старий
      ланцюжок = новий, для `full` і для `base` (`new-project`); migration drift чистий;
      `make test-pg` (зокрема PG-тест аудиту) на стиснутому ланцюжку.
- [x] Документація: `backend/database.md` (обидві локалі) — стислий ланцюжок; посилання на прибрані міграції в
      `audit-log`, `notifications`, `testing`, `deployment`, `roles-capabilities` — на `…_init`.

Реалізація: `20261017193054_init` — `drizzle-kit generate` з базової схеми (схеми модулів на час генерації
прибрано) + тригер `audit_events_no_update`; id snapshot = id останнього базового (`ca8036ac-…`), міграції модулів не
змінено. Порівняння (контейнер pgvector, чисті БД): `full` — каталог 422 = 422, `pg_dump` однаковий після нормалізації
(порядок колонок `password_reset_tokens.target_email`, рядки `\restrict`); `base` (`new-project`) — каталог 254 = 254,
`pg_dump` однаковий; тригер на місці, `vector` у `base` немає.

**Готово:** `make check`; `make test-pg` / `make test-redis` (виконано / пропущено); порівняння
схем (обидва профілі) у PR; ручний прогін `profiles.yml` зелений.

## feat-413. GitHub template repository

Залежності: feat-412.

- [x] Шлях «Use this template» → проєкт: у копії шаблону, створеній GitHub, `new-project` перетворює
      дерево на проєкт на місці (профіль, перейменування, реєстр, `.template.json` з комітом
      шаблону, знайденим за деревом кореневого коміту копії); у checkout самого шаблону команда
      відмовляє.
- [x] Документація (uk + en): `guide/new-project.md` (розділ про template repository), README.
- [x] Зовнішні кроки (позначити репозиторій як template, налаштування) — не в PR: точні команди —
      в описі PR для власника; власник позначив репозиторій (`isTemplate: true`).

Реалізація: `make new-project NAME=… PROFILE=… ARGS=--in-place` ([`scripts/new-project.mjs`](../../scripts/new-project.mjs):
`inPlaceProblem`, `findTemplateCommit`, `newProjectInPlace`): копія з одним комітом і без змін; коміт шаблону —
за деревом кореневого коміту в останніх 500 комітах гілки за замовчуванням репозиторію шаблону (`--template-repo`,
`--template-commit` без мережі); проєкт робиться звичайним `newProject` у тимчасовій теці й замінює файли checkout, крім
`.git`; нічого не комітиться. Workflow публікації окремого template-репозиторію не потрібен: «Use this template» дає
копію шаблону, яку ця команда перетворює на проєкт, а `template:add` бере модулі з коміту шаблону.

**Готово:** `make check`; сценарій у тестах скриптів (копія з одним кореневим комітом → проєкт;
checkout шаблону → відмова); ручний прогін `profiles.yml` зелений; `pnpm docs:build && pnpm
docs:verify`.

## Виправлення після рев'ю Ф4

Рев'ю Ф4 (feat-398…413) повернуло REQUEST CHANGES; реліз `dev` → `main` (#1229) чекає на ці виправлення.

### feat-414. new-project --in-place: безпека

Залежності: feat-413.

- [x] Shallow clone (`git rev-parse --is-shallow-repository`) відмовляється до перевірки кількості комітів,
      з порадою клонувати без `--depth`; пошук коміту шаблону не робить checkout shallow (fetch у тимчасовий
      репозиторій).
- [x] Перед записом — перевірка конфліктів між файлами проєкту й локальними невідстежуваними/ігнорованими
      файлами: наявний `packages/backend/.env` лишається (згенерований не записується), будь-який інший
      конфлікт — відмова зі списком шляхів, дерево не змінене.
- [x] Заміна файлів checkout — усе або нічого (журнал `scripts/change-plan.mjs`): збій на будь-якому кроці
      повертає дерево (байти й права файлів), генератор лишається.
- [x] `--template-commit` — лише повний SHA (40 hex), як перевіряє `template:add`; перевірка до перетворення.
- [x] Тести детерміновані, незалежні від того, як клоновано checkout: «checkout шаблону» — тимчасовий
      репозиторій з історією; shallow clone (`git clone --depth=1 file://…`); наявний `.env`; конфлікт
      з непорожньою ігнорованою текою; відкат після збою; короткий SHA.
- [x] Документація (uk + en): `guide/new-project.md`, розділ про `--in-place`.

**Готово:** `make check`; знахідки 1–3 відтворено вручну на тимчасових копіях до й після виправлення
(у PR); `pnpm docs:build && pnpm docs:verify`.

### feat-415. Error reporters переживають синхронний throw; гайд фіксує стискання міграцій

Залежності: feat-408, feat-412.

- [x] Порт error reporter: синхронний throw з `init()` / `flush()` одного репортера не зупиняє решту
      (try/catch навколо виклику плюс обробка відхиленого promise) — бекенд і фронтенд, тести на обидва.
- [x] `guide/new-project.md` (uk + en): замість «стискання міграцій ще не зроблене» — результат feat-412:
      новий проєкт `base` має одну міграцію, `full` — п'ять.

**Готово:** `make check`; `pnpm docs:build && pnpm docs:verify`.

### feat-416. new-project --in-place: відкат, образ у .env, дерево коміту шаблону

Друге рев'ю `--in-place` (на `dev` 0907e415). Залежності: feat-414.

- [x] Відкат не зупиняється на першій помилці: кожен крок журналу виконується, невдалі перелічено в
      помилці з порадою відновити вручну; план зі шляхом, недоступним для запису, відмовляється до першої
      зміни (`scripts/change-plan.mjs`). Тести зі справжньою відмовою файлової системи (крім root).
- [x] Збережений `packages/backend/.env` узгоджено з проєктом: `POSTGRES_IMAGE` профілю, типові значення
      шаблону (`PGSQL_DB_NAME`) — значення проєкту, відсутні `APP_NAME` / `REDIS_PREFIX` додано; секрети й
      ручні значення лишаються; друкуються лише назви змін.
- [x] `.template.json` записує `template.tree` (дерево копії); `template:add` перевіряє дерево коміту
      шаблону до будь-якого запису і відмовляє іншій ревізії та запису без `tree`.
- [x] Документація (uk + en): `guide/new-project.md`, `guide/template-add.md`, `backend/modules.md`.

**Готово:** `make check`; три знахідки відтворено вручну до й після (у PR); `pnpm docs:build && pnpm
docs:verify`; ручний прогін `profiles.yml` зелений.

## Після першого зрізу

Не реєструвати, доки перший зріз не завершено; обсяг уточнити за його результатом.

- **`oauth` і `push`:** зареєстровано — розділ «Другий зріз» вище (feat-405…407).
- **`sentry`, `pwa`, `themes`, стискання міграцій, GitHub template repository:** зареєстровано —
  розділ «Третій зріз» вище (feat-408…413).
