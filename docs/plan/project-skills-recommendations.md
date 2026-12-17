# Які скіли можна додати

**Статус:** виконано в feat-473 (2026-12-17): скіли `docs-page`, `feature-workflow`,
`plan-to-features`, `db-migration`, `env-variable`, `template-module`, файл
`frontend-screen/references/custom-view.md`, скрипт `scripts/feature-registry.mjs`
(`make feature-next-id`, `make feature-finish`), правила й перелік скілів у `docs/agents/skills.md`.
Не зроблено: перевірка команд у `make verify-skills` (розділ «Інструменти для скілів»,
зареєстровано як feat-474) і пункти «Можливі пізніше». Рекомендації — від 2026-12-14, переглянуто
2026-12-17 на `dev` @ `147aa2e6`.

## Навіщо

Зараз у проєкті чотири скіли: `backend-feature`, `scheduled-job`, `background-job` і
`frontend-screen`. Решта повторюваної роботи агентів спирається лише на AGENTS.md і документацію.
Найчастіше помилки виникають на тих самих перевірках: `docs:verify` (сторінку не оновлено в обох
локалях, немає двійника чи `sidebar`), граф бандла (ADR 0005), бюджет cold-start і drift міграцій.
Друге джерело помилок — механічні кроки процесу: наступний вільний id фічі й перенесення рядка в
архів в останньому коміті.

## Правила для кожного нового скіла

Перенесено в `docs/agents/skills.md` (feat-473): там вони єдине джерело правди.

## Рекомендовані скіли

Ранжування — за частотою роботи і ціною помилки.

### 1. `docs-page` — двомовна документація (пріоритет: високий)

**Тригери:** «додай сторінку документації», «задокументуй X», «онови документацію»; зміна публічної
поведінки бекенду (маршрут, env, middleware, міграція, схема БД).

**Джерело правди:** розділ Documentation в AGENTS.md, `documentation/scripts/verify-dist.mjs`
(`TWINS`), `documentation/.vitepress/config.ts` (групи sidebar).

**Основний сценарій — оновлення наявної сторінки**, бо він трапляється частіше за нову. Скіл
містить таблицю «змінив → онови», обидві локалі:

| Зміна                     | Сторінка                                            |
| ------------------------- | --------------------------------------------------- |
| змінна оточення           | `documentation/backend/configuration.md`            |
| міграція, схема БД        | `documentation/backend/database.md`                 |
| middleware                | `documentation/backend/middlewares.md`              |
| маршрут, поведінка домену | сторінка домену в `documentation/backend/<name>.md` |

**Кроки для нової сторінки:**

1. Створити дві сторінки: `documentation/<path>.md` (українська) і `documentation/en/<path>.md`
   (англійська). Посилання в `en/` починаються з `/en`.
2. Frontmatter `sidebar: { group, order, label? }`; група має існувати в `config.ts`.
3. Писати за кодом, із GitHub-посиланнями. Те, чого ще немає в коді, — під `::: warning План`.
   Секрети — лише плейсхолдерами.
4. Якщо сторінка використовує `<!--@include-->`, джерело додати в `paths` у
   `.github/workflows/docs.yml`.
5. Запустити `pnpm docs:build && pnpm docs:verify`.

**Готово, коли:** `docs:verify` проходить (h1, текст, пункт sidebar і двійник), а обидві локалі
змінено в одному PR.

**У тій самій фічі:** перенести «Правила для кожного нового скіла» з цього плану в
`.claude/skills/README.md` (або в розділ Skills в AGENTS.md) і оновити перелік скілів в AGENTS.md:
зараз там названо лише `backend-feature` і `scheduled-job`.

### 2. `feature-workflow` — скрипти старту й фінішу фічі плюс тонкий скіл (пріоритет: високий)

**Тригери:** «почни feat-XXX», «заверши фічу», «відкрий PR фічі».

**Джерело правди:** `docs/agents/workflow.md`; для кількох власників —
`docs/agents/team-mode.md`. Скіл не повторює їх, а посилається.

**Що зробити кодом** (основна цінність пункту):

- `make feature-next-id`: наступний вільний id, більший за всі id у `feature_list.json`,
  `docs/history/features-archive.json` і відкритих PR (через `gh pr list`);
- `make feature-finish ID=<feat-id> PR=<number>`: переносить рядок із `feature_list.json` в архів як
  `{ id, name, status, prs, evidence }` і видаляє `feature-state/<feat-id>/`;
- шаблон `progress.md` і опису PR з місцями під рядки `test-summary:` з `make test-pg` /
  `make test-redis` і під ручну перевірку golden path.

Скрипти — з тестами поруч, як решта `scripts/*.mjs`, і з цілями в `Makefile` (`make verify-makefile`).

**Скіл (≈30 рядків):** посилання на `workflow.md`, три команди вище, нагадування про
`make check-fast` під час роботи і `make check` перед PR, чекліст «Готово, коли…».

**Обмеження:** тригер «візьми наступну фічу» лише показує кандидатів (`not-started`, залежності
`done`) і питає, яку взяти: `workflow.md` забороняє починати фічу з власної ініціативи.

**Готово, коли:** у `feature_list.json` не лишилося рядка фічі, в архіві є запис із PR, а
`feature-state/<feat-id>/` видалено.

### 3. `plan-to-features` — реєстрація фіч з плану (пріоритет: високий)

**Тригери:** «зареєструй фічі з плану», «заведи фічі для docs/plan/…».

**Джерело правди:** розділ «The registry» у `docs/agents/workflow.md`.

**Кроки:**

1. Id — через `make feature-next-id` з №2 (діапазон підряд).
2. Рядки `not-started`: `description` посилається на план, `dependencies` — лише на id з цього
   діапазону або на `done` в архіві.
3. Один PR у `dev`, у плані — таблиця id → крок.

**Готово, коли:** id не перетинаються з архівом і відкритими PR, кожна залежність існує.

Залежить від №2 (скрипт id).

### 4. `db-migration` — зміна наявної таблиці (пріоритет: середній, вище за №5–№7)

**Тригери:** «додай колонку в наявну таблицю», «зміни таблицю», «потрібен індекс». Новий ресурс —
це `backend-feature`, і обидва описи називають цю межу.

**Джерело правди:** `documentation/en/backend/database.md` (розділи «adding a column» і «How to
change the schema»), розділ Toolchain notes в AGENTS.md (drizzle `1.0.0-rc.5`, міграції у форматі
«папка на міграцію»).

**Кроки:**

1. Змінити `packages/backend/src/database/schema.ts`; зв'язки — через `defineRelations`.
2. Запустити `make db-generate ARGS="--name <change>"`. Міграції, що вже є на `dev`, ніколи не
   редагувати; міграцію своєї ще не злитої гілки можна згенерувати заново.
3. Колонка `NOT NULL` на таблиці з даними: default або backfill у SQL міграції.
4. Оновити шари: repository → transformer (allow-list полів) → схеми відповіді в `shared`;
   branded id для нових посилань.
5. Запустити `make check-migration-drift` і `make test-pg` (з кількістю виконаних і пропущених).
6. Оновити `documentation/backend/database.md` та сторінку домену в обох локалях (№1).

**Готово, коли:** drift чистий, PG-тести виконано (а не пропущено), документацію оновлено.

### 5. `env-variable` — нова змінна оточення (пріоритет: середній)

**Тригери:** «додай змінну оточення», «зроби X налаштовуваним через env».

**Джерело правди:** `packages/backend/.env.example`, `documentation/en/backend/configuration.md`.

**Кроки:**

1. Змінна в `packages/backend/.env.example` з безпечним значенням або плейсхолдером.
2. Схема конфігурації бекенду (валідація і значення за замовчуванням).
3. Якщо змінна потрібна в контейнері — compose-файли; `make verify-compose` має лишитися зеленим.
4. Якщо змінна належить модулю — поле `env` у його маніфесті (`modules/<name>/module.json`).
5. Сторінка `configuration.md` в обох локалях (№1).

**Готово, коли:** `make check` зелений, а змінна описана в `.env.example` і документації.

### 6. `template-module` — опціональний модуль шаблону (пріоритет: середній)

**Тригери:** «зроби X опціональним модулем», «новий модуль», «винеси X в модуль».

**Джерело правди:** `documentation/en/backend/modules.md`, `scripts/modules.mjs`, наявні маніфести
`modules/<name>/module.json`.

**Кроки:**

1. Код модуля: `app/modules/<name>/` (бекенд), `packages/frontend/src/modules/<name>/` (фронтенд).
2. Маніфест: `files`, `slots` (рядки під `// @module-imports` і `// @module-slot <slot>`),
   `edits` (базовий текст, що згадує модуль: `with` → `without`), `env`, `packages`, `migrations`,
   `docs`, `inBase`, `requires`.
3. Додати модуль у потрібний профіль у `modules/profiles.json`.
4. Запустити `make verify-modules`. Потім створити `base`-проєкт
   (`make new-project NAME=<name> PROFILE=base`) і пройти в ньому `make check` та
   `make verify-skills`.

**Готово, коли:** `strip` і `add` повертають дерево байт у байт, а `base`-проєкт зелений.

### 7. Сторінка без ресурсу — `references/` у `frontend-screen` (пріоритет: середній)

Окремий скіл `frontend-view` не потрібен: CRUD-екрани генерує `frontend-screen`, а два скіли з
тригером «додай сторінку» конфліктуватимуть. Без покриття лишаються сторінки, що не є CRUD
(дашборд, налаштування, статична сторінка). Для них — файл
`.claude/skills/frontend-screen/references/custom-view.md`, на який SKILL.md посилається.

**Джерело правди:** `documentation/en/frontend/architecture.md` (розділ «Where to change the code»),
ADR 0005, `packages/frontend/src/router/index.ts`.

**Зміст:**

1. Компонент сторінки в `views/` (PascalCase), елементи — в `components/`, спільний стан — у
   `stores/`, логіка — у `composables/useName.ts`.
2. Маршрут у `router/index.ts` з лінивим імпортом, щоб не зламати бюджет cold-start для `/login`.
3. Дані — через data layer (`useApiQuery`, `useApiForm`), типи відповіді — через `import type`.
   Схеми валідації не потрапляють у бандл: це перевіряє `check-bundle-graph`.
4. Тексти — у `locales/` (`i18n:check`).
5. Unit-тест поруч із кодом; e2e у `packages/frontend/e2e/` для видимої поведінки; скріншоти в PR.

**Готово, коли:** проходять `check-bundle-graph`, `check-cold-start` та e2e.

## Інструменти для скілів

- **`make verify-skills` перевіряє і команди.** Зараз він перевіряє лише шляхи. Варто додати
  перевірку, що названі в скілах `make <target>` існують у `Makefile`, а `pnpm <script>` — у
  `package.json` відповідного пакета. Інакше перейменування цілі (`db-generate`,
  `check-migration-drift`, `verify-modules`) ніхто не помітить. Окрема невелика фіча, бажано
  перед №2–№5.

| Крок                                                                                 | Фіча     |
| ------------------------------------------------------------------------------------ | -------- |
| Перевірка команд (`make`, `pnpm`) і груп sidebar скіла `docs-page` у `verify-skills` | feat-474 |

## Можливі пізніше

- **`release`** — релізний PR `dev` → `main`. Процес займає кілька рядків у розділі «Branches and
  CI» в AGENTS.md і відбувається рідко, а тригер «злий dev у main» ризикований. Якщо релізи
  почастішають — скрипт `make release-pr`, який відкриває PR і стежить за CI, без кроку злиття:
  злиття в `main` лише з явного дозволу власника на кожен реліз.
- **`ws-route`** — окремий скіл для WebSocket-маршруту в наявній фічі. Зараз це
  `backend-feature/references/websocket.md`; варто винести, якщо WS-маршрути додаватимуть без нової
  фічі.
- **`permission`** — нове право й роль (`shared/src/access/index.ts`, `route-permissions.spec.ts`).
  Зараз це розділ Step 4 у `backend-feature`.

## Порядок

1. №1 `docs-page` разом із перенесенням правил і оновленням переліку скілів в AGENTS.md.
2. Перевірка команд у `make verify-skills`.
3. №2 `feature-workflow` (скрипти, потім скіл), одразу за ним №3 `plan-to-features`.
4. №4 `db-migration`, №5 `env-variable`.
5. №7 `references/custom-view.md` у `frontend-screen`.
6. №6 `template-module` — коли з'явиться задача на модуль.

Кожен пункт додається окремою фічею, а `make verify-skills` перевіряє його шляхи.
