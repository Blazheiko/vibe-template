# Ф4: модулі й профілі — task list

**Статус:** не розпочато (2026-12-09). План і обґрунтування — розділ «Ф4» у
[`template-simplification-plan.md`](./template-simplification-plan.md); тут лише порядок робіт і
критерії готовності. Номери `feat-XXX` — кандидати (наступний вільний на 2026-12-09 — `feat-398`),
у `feature_list.json` ще не зареєстровані. Шляхи й кількості — на момент написання, шукати за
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

- [ ] Іменовані якорі в точках реєстрації (`// @module-slot routes`, `ws-routes`, `jobs`, `seed`,
      `startup`, фронтенд: `router`, `menu`, `admin-pages`); кожен модуль підключається одним
      рядком (або блоком) у кожному слоті.
- [ ] `promptService.load()` у `src/index.ts` → startup-хук модуля `ai`, викликаний зі слоту.
- [ ] `llm-prompt-retention` → реєструється модулем `ai` у слоті `jobs`.
- [ ] Сід промптів (`db/seed/prompts.ts`, `llmSystemPrompts` у `drizzle-seed-store.ts`,
      `SEED_PROMPTS` у `run-seed.ts`) → сід модуля `ai` у слоті `seed`; ідемпотентність
      (`onConflictDoNothing` за `type`) під тестом.
- [ ] Маршрути `prompts`, `llm-usage`, `support` (HTTP і WS) — через слоти.
- [ ] Фронтенд: маршрути, меню, адмін-сторінки KB/промптів/використання LLM — через слоти.
- [ ] Перевірка межі: базовий код (усе поза файлами модулів) не імпортує модулі `ai` / `support`;
      `support` імпортує з `ai` лише публічний вхід. Правило — у `layering.spec.ts` або ESLint.
- [ ] Інвентар файлів кожного модуля (бекенд, фронтенд, `shared`, тести, документація обох
      локалей, env-змінні з `.env.example`, залежності пакетів) — чернетка майбутнього маніфесту.

**Готово:** `make check` чистий; `make test-pg` / `make test-redis` (виконано / пропущено);
`pnpm --filter frontend test:e2e`; правило межі червоніє на навмисному імпорті з базового коду.

## feat-399. pgvector з бази, розділення міграцій `ai` / `support`

Залежності: feat-398.

- [ ] ADR: одноразове переписування застосованих міграцій (виняток із правила AGENTS.md;
      продакшну немає); що робити з локальними БД, які застосували старий ланцюжок
      (`db:reset`).
- [ ] Увесь DDL таблиць `ai` і `support` з 10 міграцій вище переноситься в міграції модулів
      (по одній на модуль, у кінці ланцюжка); базові міграції їх більше не містять. Окремо
      розібрати `…_user_role_staff_roles`: що в ній стосується `llm_*`.
- [ ] Власний SQL модуля `support` окремим файлом: DO-блок (випадки «розширення недоступне» і
      «немає права встановити», з підказкою) → `CREATE EXTENSION IF NOT EXISTS vector`.
- [ ] `db:create` і `pg-global-setup.ts` не виконують `CREATE EXTENSION`; перевірка розширення з
      `harness.pg.test.ts` → PG-тест модуля `support`.
- [ ] `POSTGRES_IMAGE` у `docker-compose.yml`, prod-compose, CI-workflows і `.env.example`
      (у шаблоні — `pgvector/pgvector:pg16`, бо шаблон = `full`); `verify-compose*.mjs` знають
      змінну.
- [ ] Перевірити, що `pgvector/pgvector:pg16` відкриває том даних `postgres:16` (перехід образу з
      тим самим томом).
- [ ] Документація: `documentation/backend/database.md`, `ai.md`, `configuration.md`,
      `deployment.md` (обидві локалі).

**Готово:** схема чистої БД після нового ланцюжка збігається зі схемою до змін (дамп схеми
порівняно, включно з тригером `audit_events_no_update`); migration drift чистий; `make test-pg`
(виконано / пропущено); на `postgres:16` міграція модуля `support` зупиняється помилкою DO-блоку;
`make check`; `pnpm docs:build && pnpm docs:verify`; зміни workflows запущено вручну
(`gh workflow run … --ref <branch>`), посилання в `progress.md`.

## feat-400. Маніфест, профілі, механізм `strip` / `add`

Залежності: feat-399.

- [ ] Спільний механізм плану змін, винесений із `scripts/gen-resource.mjs`: побудова плану без
      змін, перевірка дрейфу, застосування з відкатом на збої, повідомлення про ручне відновлення.
      `gen:resource` переходить на нього без зміни поведінки (його тести зелені).
- [ ] Формат маніфесту (`modules/<name>/module.*`): файли, слоти реєстрації, env, залежності
      пакетів, власний SQL, вимоги до інфраструктури, `requires`.
- [ ] Маніфести `ai` і `support` (`support.requires = ["ai"]`) з інвентарю feat-398.
- [ ] `modules/profiles.*`: `base: []`, `full: [ai, support]` (решта модулів ще не виділена й лишається
      в обох профілях).
- [ ] Операції над деревом (без БД): видалення модуля й додавання модуля з джерела; перевірка
      `requires` в обидва боки; перевірки сумісності до запису (якорі, зайняті файли).
- [ ] Перевірка маніфесту в `make check`: кожен файл модуля належить рівно одному маніфесту,
      кожен слот, названий маніфестом, існує.

**Готово:** у тимчасовій копії `strip X && add X` повертає код і реєстрації байт у байт для `ai`,
`support` і обох разом; `add support` без `ai` зупиняється до змін; видалення `ai` за наявного
`support` зупиняється; примусовий збій посеред застосування лишає дерево без змін; `make check`.

## feat-401. `make new-project NAME=… PROFILE=base|full`

Залежності: feat-400.

- [ ] Створює проєкт в окремому каталозі; вихідний checkout не змінюється (перевірка: `git status`
      шаблону чистий після запуску й повторного запуску).
- [ ] Застосовує профіль: видаляє модулі й формує узгоджений ланцюжок міграцій і snapshots
      (`prevIds`) для профілю; migration drift проєкту чистий.
- [ ] `.template.json`: репозиторій + SHA / тег шаблону, встановлені модулі,
      `postgres: compose | external` (за замовчуванням `compose`).
- [ ] `POSTGRES_IMAGE` за фактичним складом (`base` → `postgres:16`).
- [ ] Перейменування: пакети, заголовки, manifest, теги образів, compose project, `APP_NAME`,
      конфігурація VitePress, URL документації й репозиторію. Правило — перелік «згадок шаблону» і
      винятки (атрибуція, історичні посилання) — записати в документації команди; перевірка —
      пошук старої назви й адрес у конфігурації, збірці й зібраній документації.
- [ ] Порожній `feature_list.json`, згенеровані секрети в `.env`.
- [ ] Рішення про Git-історію: створювати за прапорцем (і перевіряти) або явно поза прийманням.
- [ ] Документація «Новий проєкт» (обидві локалі) + target у `Makefile` з `## description`.

**Готово** — наскрізний прогін: `make new-project NAME=acme PROFILE=base` в окремий каталог →
`postgres:16` → `db:create` → `db:migrate` → `db:seed --demo` → старт → вхід демо-адміна з MFA →
відкрито захищений адмінський маршрут. У `base`: `vector` немає в `pg_extension`, маршрутів `ai` /
`support` немає, `make check` і `make test-pg` (виконано / пропущено) зелені. Те саме для
`PROFILE=full` на образі pgvector, міграції й реєстрація модулів працюють. Перевірка назв чиста.

## feat-402. `pnpm template:add <module…>` у згенерованому проєкті

Залежності: feat-401.

- [ ] Джерело модуля — версія шаблону з `.template.json` (не поточний `dev`).
- [ ] Перевірки до запису: якорі, зайняті файли, `requires`, перевірка дрейфу; для `external` —
      pgvector (три випадки) через підключення до БД.
- [ ] Нова міграція модуля з поточною позначкою часу в кінці ланцюжка: таблиці зі схеми модуля +
      власний SQL. Наявні міграції не змінюються. БД команда не чіпає.
- [ ] Один план запису: файли обох модулів, міграція, `.env.example`, `.env` (лише `POSTGRES_IMAGE`
      та env модуля, решта значень недоторкана), `.template.json`; відкат на збої.
- [ ] Повідомлення після успіху: перестворити сервіс PostgreSQL (`make services-up`), потім
      `db:migrate` і `db:seed`.
- [ ] Документація команди (обидві локалі), зокрема вимога pgvector для керованої БД.

**Готово:** у проєкті `base` на `postgres:16` з уже створеним демо-адміном: `template:add support`
зупиняється на `requires`; `template:add ai support` змінює лише файли → сервіс перестворено з тим
самим томом на образі з `.env` → демо-адмін зберігся → `db:migrate` → `db:seed` створює промпти,
повторний `db:seed` без дублікатів → старт: `promptService.load()` читає промпти, маршрути `ai` /
`support` відповідають, тести модулів зелені. Для `external`: два випадки pgvector зупиняють
команду до змін. Примусовий збій посеред `add` лишає дерево без змін.

## feat-403. Nightly-перевірка профілів

Залежності: feat-402.

- [ ] Workflow (nightly + ручний запуск): наскрізні прогони feat-401 для `base` і `full` і
      сценарій `add` feat-402, кожен на своєму образі PostgreSQL.
- [ ] Workflow запущено вручну на гілці, включно зі сценаріями відмови (`requires`, pgvector);
      посилання на прогони — у `progress.md` і PR.
- [ ] Відмітка в плані: перший зріз Ф4 завершено, посилання на прогони.

**Готово:** обидва профілі й сценарій `add` зелені в ручному прогоні workflow.

## Після першого зрізу

Не реєструвати, доки перший зріз не завершено; обсяг уточнити за його результатом.

- **`oauth` і `push`:** спершу рішення про базовий auth без них — `account-claim` видаляє
  OAuth-прив'язки й push-підписки, `sign-in-methods` читає OAuth-репозиторій. Ймовірний шлях —
  порти «очищення при claim» і «джерело способів входу», які модуль реєструє в слоті.
- **`sentry`, `pwa`, `themes`** — за тією ж моделлю, по одному.
- **Стискання міграцій у `new-project`:** приймання — порівняння схем двох чистих БД (повний
  ланцюжок проти базової міграції), включно з SQL поза snapshot, і PG-тест аудиту на стиснутій БД.
- **GitHub template repository.**
