# Які скіли можна додати

**Статус:** рекомендації (2026-12-14), без записів у `feature_list.json`. Кожен скіл — кандидат на
окремий `feat-XXX`. Висновки взято з аудиту `.claude/skills/` на `dev` @ `9d2065eb`. Виправлення
двох наявних скілів і перевірка `make verify-skills` зроблені окремо: feat-454, PR #1281.

## Навіщо

Зараз у проєкті два скіли, `backend-feature` і `scheduled-job`. Решта повторюваної роботи
агентів спирається лише на AGENTS.md і документацію. Серед останніх 300 комітів близько 40 — це
«Mark feat-XXX done» або «review fixes», тобто процесні кроки, які щоразу виконують з нуля.
Найчастіше помилки виникають на тих самих перевірках: `docs:verify` (сторінка без двійника чи
`sidebar`), граф бандла (ADR 0005), бюджет cold-start і drift міграцій.

## Правила для кожного нового скіла

Перевірено на feat-454, тому їх варто тримати для всіх скілів:

- **Скіл тонкий.** Він посилається на документ-джерело правди і містить чекліст «Готово, коли…»,
  як `scheduled-job`. Якщо скіл розходиться з документом чи кодом, правий код, а скіл
  повідомляє, що він застарів.
- **Довгі розділи — у `references/`.** Їх завантажують лише тоді, коли вони потрібні.
- **Лише те, що є в профілі `base`.** Зразки й шляхи беруться тільки з базового профілю; решта
  пишеться через плейсхолдер (`app/modules/<name>/`). `make verify-skills` у
  `PROFILE=base`-проєкті інакше впаде.
- **Для файлів, що з'являються лише після генерації, — плейсхолдер:** `features/<name>/schemas.ts`,
  а не `schemas.ts`.
- **`description` без `<`/`>`, до 1024 символів.** Тригери в ньому — дії («додай», «створи»).
  Питання тільки читають: жодної гілки, статусу чи коміту.
- **Писати за `mattpocock-skills:writing-for-agents`.** Зміна патерну, який описує скіл, оновлює
  скіл у тому самому PR.

## Рекомендовані скіли

Ранжування — за частотою роботи і ціною помилки.

### 1. `feature-workflow` — старт і фініш фічі (пріоритет: високий)

**Тригери:** «почни feat-XXX», «візьми наступну фічу», «заверши фічу», «відкрий PR».

**Джерело правди:** `docs/agents/workflow.md`; для кількох власників —
`docs/agents/team-mode.md`.

**Кроки:**

1. Перевірити дерево (`git status`); якщо воно брудне, працювати в `git worktree`.
2. `git fetch`; прочитати `origin/dev:feature_list.json` і відкриті PR (`gh pr list --base dev`).
3. Визначити наступний вільний id: він має бути більшим за всі id у `feature_list.json`,
   `docs/history/features-archive.json` і відкритих PR.
4. Гілка від `origin/dev`. Перший коміт додає рядок зі статусом `in_progress` і
   `feature-state/<feat-id>/progress.md`.
5. `./init.sh` — на червоному baseline не будувати.
6. Definition of Done за обсягом змін: `make check`; e2e для UI; `make test-pg` /
   `make test-redis` з кількістю виконаних і пропущених тестів; `pnpm docs:build && pnpm docs:verify`.
7. PR у `dev` з доказами в описі.
8. Останній коміт переносить рядок в архів (`{ id, name, status, prs, evidence }`) і видаляє
   `feature-state/<feat-id>/`. Merge commit.

**Готово, коли:** у `feature_list.json` не лишилося рядка фічі, в архіві є запис із PR, а
`feature-state/<feat-id>/` видалено. На `dev` зараз такий стан пропущено для feat-453.

### 2. `docs-page` — двомовна сторінка документації (пріоритет: високий)

**Тригери:** «додай сторінку документації», «задокументуй X», зміна публічної поведінки бекенду
(маршрут, env, middleware, міграція, схема БД).

**Джерело правди:** розділ Documentation в AGENTS.md, `documentation/scripts/verify-dist.mjs`
(`TWINS`), `documentation/.vitepress/config.ts` (групи sidebar).

**Кроки:**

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

### 3. `frontend-view` — сторінка Vue SPA (пріоритет: високий)

**Тригери:** «додай сторінку», «новий екран», «покажи X у UI».

**Джерело правди:** `documentation/en/frontend/architecture.md` (розділ «Where to change the code»),
ADR 0005, `packages/frontend/src/router/index.ts`.

**Кроки:**

1. Компонент сторінки в `views/` (PascalCase), елементи — в `components/`, спільний стан — у
   `stores/`, логіка — у `composables/useName.ts`.
2. Маршрут у `router/index.ts` з лінивим імпортом, щоб не зламати бюджет cold-start для `/login`.
3. Дані — через `callApi(<contract>, …)`, а типи відповіді — через `import type`. Схеми валідації
   не потрапляють у бандл: це перевіряє `check-bundle-graph`.
4. Тексти — у `locales/`.
5. Unit-тест поруч із кодом; e2e у `packages/frontend/e2e/` для видимої поведінки.
6. Запустити `make check` і `pnpm --filter frontend test:e2e`. Для PR потрібні скріншоти.

**Готово, коли:** проходять `check-bundle-graph`, `check-cold-start` та e2e, а скріншоти є в PR.

### 4. `template-module` — опціональний модуль шаблону (пріоритет: середній)

**Тригери:** «зроби X опціональним модулем», «новий модуль», «винеси X в модуль».

**Джерело правди:** `documentation/en/backend/modules.md`, `scripts/modules.mjs`, наявні маніфести
`modules/<name>/module.json`.

**Кроки:**

1. Код модуля: `app/modules/<name>/` (бекенд), `packages/frontend/src/modules/<name>/` (фронтенд).
2. Маніфест: `files`, `slots` (рядки під `// @module-imports` і `// @module-slot <slot>`),
   `edits` (базовий текст, що згадує модуль: `with` → `without`), `env`, `packages`, `migrations`,
   `docs`, `inBase`, `requires`.
3. Додати модуль у потрібний профіль у `modules/profiles.json`.
4. Запустити `make verify-modules`. Потім створити `PROFILE=base`-проєкт
   (`node scripts/new-project.mjs --profile base --no-lockfile`) і пройти в ньому `make check`
   та `make verify-skills`.

**Готово, коли:** `strip` і `add` повертають дерево байт у байт, а `base`-проєкт зелений.

### 5. `release` — релізний PR `dev` → `main` (пріоритет: середній)

**Тригери:** «зроби реліз», «релізний PR», «злий dev у main».

**Джерело правди:** розділ «Branches and CI» в AGENTS.md.

**Кроки:**

1. Створити PR `dev` → `main` (`gh pr create --base main --head dev`).
2. Стежити за CI: `quality` і `e2e` обов'язкові; `pg-tests`, `redis-tests`, `e2e-extra`,
   `docker-images`, `docs` запускаються за шляхами.
3. Збій виправляти через `dev`, а не в `main`.
4. Після мерджу: `git switch dev && git merge --ff-only origin/main && git push`.
5. PR від Dependabot, злитий прямо в `main`, одразу зливати назад у `dev`.

**Готово, коли:** CI зелений, PR злито, а `dev` перемотано на `origin/main`.

**Обмеження:** злиття в `main` — лише з явного дозволу власника на кожен реліз.

### 6. `db-migration` — зміна наявної таблиці (пріоритет: середній)

**Тригери:** «додай колонку», «зміни таблицю», «потрібен індекс».

**Джерело правди:** `documentation/en/backend/database.md`, розділ Toolchain notes в AGENTS.md
(drizzle `1.0.0-rc.5`, міграції у форматі «папка на міграцію»).

**Кроки:**

1. Змінити `packages/backend/src/database/schema.ts`; зв'язки — через `defineRelations`.
2. Запустити `make db-generate ARGS="--name <change>"`. Застосовані міграції ніколи не редагувати.
3. Оновити шари: repository → transformer (allow-list полів) → схеми відповіді в `shared`.
4. Запустити `make check-migration-drift` і `make test-pg` (з кількістю виконаних і пропущених).
5. Оновити `documentation/backend/database.md` та сторінку домену в обох локалях.

**Готово, коли:** drift чистий, PG-тести виконано (а не пропущено), документацію оновлено.

## Можливі пізніше

- **`ws-route`** — окремий скіл для WebSocket-маршруту в наявній фічі. Зараз це
  `backend-feature/references/websocket.md`; варто винести, якщо WS-маршрути додаватимуть без нової
  фічі.
- **`permission`** — нове право й роль (`shared/src/access/index.ts`, `route-permissions.spec.ts`).
  Зараз це розділ Step 4 у `backend-feature`.

## Порядок

Спершу №1, №2 і №3: вони покривають найчастішу роботу й найчастіші падіння перевірок. №4–№6 —
коли з'явиться відповідна задача. Кожен скіл додається окремою фічею, а `make verify-skills`
перевіряє його шляхи.
