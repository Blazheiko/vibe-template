# Спеки в корені `packages/backend/src/app`: перенос і групування

**Статус:** чернетка (2026-12-11), фічі ще не заведені в `feature_list.json`. Кандидати на id —
`feat-418` (крок A) і `feat-419` (крок B); id беруться в момент старту з `origin/dev`.

## Проблема

У корені `packages/backend/src/app/` лежать чотири файли, і всі — тести, жоден не тестує модуль
`app/`:

| Файл                    | Рядків | Що перевіряє                                                                                      |
| ----------------------- | -----: | ------------------------------------------------------------------------------------------------- |
| `layering.spec.ts`      |   1784 | правила імпорту між шарами, фічами й модулями та відсутність runtime-циклів для **всього** `src/` |
| `shared-brands.spec.ts` |     81 | бренди `EntityId` і row id (`domain/ids.ts`) та їх виклики (`webauthnCredentialRepository`)       |
| `secret-brands.spec.ts` |    114 | бренди секретів і MFA-id (`domain/secrets.ts`) на реальних місцях виклику                         |
| `time-brands.spec.ts`   |    216 | одиниці часу `shared/brand` на межі з Redis, сесіями, адмін-каналом, `shared/mfa` і самі одиниці  |

Наслідки:

- `layering.spec.ts` сканує `src/` від `packageRoot`, перевіряє `vendor/`, `database/`, `scripts/`,
  `modules/` і виключає `test-support/`, а лежить в `app/`, тож здається тестом лише `app/`;
- brand-спеки відірвані від модулів, контракт яких перевіряють, а назва `shared-brands` вводить в
  оману (зі `shared` береться лише `EntityIdSchema`);
- `time-brands.spec.ts` змішує шість незалежних власників в одному файлі.

## Принцип групування

1. **Тест лежить поруч із модулем, контракт якого він фіксує.** Перевірка бренду на місці виклику
   належить модулю, що бренд **оголошує**; якщо бренд із `shared`, то модулю бекенду, що його
   **споживає** (Redis-хелпер, реєстр адмін-каналу).
2. **Наскрізні статичні перевірки `src/`** (граф імпортів, межі шарів) живуть в окремій папці
   `src/architecture/`, а не в шарі, який перевіряють. Аналог на фронтенді:
   `packages/frontend/src/__tests__/module-boundary.spec.ts`.
3. **`test-support/`** лишається для допоміжного коду тестів і мета-тестів про самі тести
   (`skipped-suites.spec.ts`, `shared-source.spec.ts`). Архітектурні тести перевіряють продакшн-код,
   тож туди не йдуть.
4. Назви compile-time спек на місцях виклику однакові: `<модуль>-call-sites.spec.ts`.

Після обох кроків у корені `app/` немає файлів, лише папки.

## Крок A: `layering.spec.ts` → `src/architecture/` (feat-418)

Цільова структура:

```
packages/backend/src/architecture/
├── import-graph.ts          # ts.Program, збирач ребер з AST, resolveImport, bindings, re-export
├── import-graph.spec.ts     # тести збирача на тексті джерела (fixtures offendersOf / edgesOf)
└── layering.spec.ts         # правила шарів, фіч і модулів, цикли, негативні контроли
```

Завдання:

1. `git mv src/app/layering.spec.ts src/architecture/layering.spec.ts`; глибина `packageRoot`
   (`new URL('../../', import.meta.url)`) лишається тією самою (`src/architecture` → пакет — теж
   два рівні), але перевірити це явно.
2. Винести збирач (типи `ImportEdge` / `ImportBinding`, побудову програми, `resolveImport`,
   виділення ребер, `MODULES_DIR`) в `import-graph.ts`, без `vitest`. Спека імпортує його відносним
   шляхом.
3. Тести збирача на тексті джерела (блоки з `offendersOf(...)` / колектор re-export / `import()` з
   літералом) перенести в `import-graph.spec.ts`; правила й негативні контроли залишити в
   `layering.spec.ts`.
4. `import-graph.ts` — не тест і не `test-support`, тож `layering.spec` побачить його як продакшн-файл
   у `src/architecture/`. Додати `architecture/` до виключень сканера (поруч із `test-support/`) і
   до `coverage.exclude` у `vitest.config.ts`; додати `src/architecture/**` до `exclude` у
   `tsconfig.build.json` (зараз там лише `*.spec.ts`, `*.test.ts` і `src/test-support/**`, тож
   `import-graph.ts` потрапив би в `dist/`).
5. Посилання на `packages/backend/src/app/layering.spec.ts` замінити на
   `packages/backend/src/architecture/layering.spec.ts`, обидві мови:
    - `documentation/backend/{architecture,adding-a-feature,controllers,modules,repositories}.md`;
    - `documentation/guide/{first-endpoint,how-backend-works}.md`, `documentation/index.md`;
    - ті самі файли в `documentation/en/`.
6. `.claude/skills/backend-feature/SKILL.md` і `.claude/skills/scheduled-job/SKILL.md`: шлях, якщо
   він там повний (зараз згадано лише назву — перевірити й лишити як є).
7. ADR, плани й `docs/history/` не правити (історичні записи, згадують лише назву файла).

Перевірка:

- кількість тестів `layering.spec` + `import-graph.spec` дорівнює кількості в старому файлі;
- негативний контроль після переносу: тимчасовий імпорт репозиторію з контролера фічі червонить
  `layering.spec.ts` (відкотити);
- `make check`; `pnpm docs:build && pnpm docs:verify`; рантайм не змінюється, `test-pg` / `test-redis`
  / e2e не потрібні.

## Крок B: brand-спеки до власників (feat-419)

### B1. `shared-brands.spec.ts` → `app/domain/ids-call-sites.spec.ts`

`git mv` з перейменуванням. Блоки `EntityId brand` і `row id brands` перевіряють `domain/ids.ts` та
його споживачів; `domain/ids.spec.ts` лишається тестом самого модуля. Якщо при переносі знайдуться
дублікати з `ids.spec.ts`, залишити один випадок у `ids.spec.ts`.

### B2. `secret-brands.spec.ts` → `app/domain/secrets-call-sites.spec.ts`

`git mv` з перейменуванням, поруч із `secrets.spec.ts`. Імпорти сервісів і репозиторіїв зі спеки
дозволені (`layering.spec` не враховує spec-файли). Коментар `feat-271 (ADR 0007, …)` переписати на
«що гарантує» (правило коментарів з `AGENTS.md`).

### B3. `time-brands.spec.ts` — розділити за власниками

| `describe`                                          | Куди                                                                          |
| --------------------------------------------------- | ----------------------------------------------------------------------------- |
| `Redis TTL helpers take the unit of their command`  | `src/vendor/utils/redis/redis-ttl.spec.ts` (новий)                            |
| `the session TTL reaches Redis as Seconds`          | `src/vendor/utils/session/session-ttl-call-sites.spec.ts` (новий)             |
| `the admin channel deadline is UnixMs`              | `src/app/services/admin/admin-channel-subscribers-call-sites.spec.ts` (новий) |
| `shared/mfa time checks`                            | `src/app/services/auth/mfa/` → дописати в `staff-policy-consumers.spec.ts`    |
| `UnixSeconds`, `units of time and their operations` | `src/architecture/shared-time-units.spec.ts` (див. рішення нижче)             |

Завдання:

1. Створити файли з таблиці, перенести блоки без змін тіла; кожен файл бере лише свої імпорти.
2. Видалити `src/app/time-brands.spec.ts`.
3. Загальна кількість `it` у п'яти файлах = 8 (як у старому); кожен `@ts-expect-error` перенесено
   (порахувати `grep -c '@ts-expect-error'` до і після: зараз 34 у `time-brands.spec.ts`).

**Рішення для чистих одиниць `shared/brand`.** Ці два блоки не чіпають бекенд-код. Їхнє природне
місце — `packages/shared`, але тести `shared` — JS на `node --test` (`test/time-units.test.js` вже
перевіряє рантайм одиниць), а `@ts-expect-error` потребує TS-компіляції. Варіанти:

- **(рекомендовано)** лишити в бекенді як `src/architecture/shared-time-units.spec.ts`: це
  перевірка типового контракту `shared`, як його компілює споживач, а `src/architecture/` — місце
  наскрізних статичних перевірок;
- перенести в `packages/shared/src/brand/type-checks.ts` за зразком `src/brands/type-checks.ts`
  (лише типи, `Expect<AssertEqual<…>>`); `@ts-expect-error` на викликах там не працює без
  емісії коду в `dist/`, тож частину випадків довелося б переписати на рівень типів. Дорожче,
  рішення за власником.

Перевірка кроку B:

- кількість тестів бекенду до і після однакова; `pnpm --filter backend typecheck` зелений (саме він
  ловить `@ts-expect-error`, що перестав бути помилкою);
- негативний контроль: прибрати один `@ts-expect-error` у кожному новому файлі — typecheck червоніє
  (відкотити);
- `make check`; документацію не чіпає (на brand-спеки посилань немає — перевірити `git grep`
  перед PR).

## Порядок і ризики

- A перед B: крок B кладе файл у `src/architecture/`, який створює A.
- Ф3 (міграція в `app/features/`) може перенести `services/admin/` і `services/auth/mfa/`. Якщо
  фіча-власник уже переїхала, спека з B3 іде в папку фічі поруч із модулем, а не в `services/`.
- Посилання в документації ведуть на `blob/main`: до релізного PR `dev` → `main` нові посилання
  ведуть на ще не існуючий шлях. Так само було з feat-417; окремої дії не треба.

## Не робимо

- Не змінюємо правил у `layering.spec.ts` — лише перенос і розділення файла.
- Не об'єднуємо brand-спеки в одну папку `brands/`: тест іде за модулем, контракт якого фіксує.
- Не чіпаємо `test-support/`.

## Додаток: групування `packages/backend/src/config` за тематикою (аналіз, 2026-12-11)

Окрема пропозиція, не входить у кроки A і B. Нижче — аналіз і рекомендація; фічу не заведено.

### Стан

31 модуль і 22 спеки (~2150 рядків). Кожен файл один раз читає env (`createEnvReader`) і експортує
готовий об'єкт; імпорт — через аліас `#config/*` (`package.json` `imports`, `tsconfig.json`
`paths`): **245 файлів, ~370 імпортів**. Найчастіші: `app` (86), `redis` (45), `session` (37),
`auth` (25), `throttle-policies` (24), `mfa` (23). Між собою конфіги майже не залежать: сім беруть
`app.ts`, `throttle-policies.ts` — `auth.ts`. ESLint (`eslint.config.ts`, рядки ~386–399) дозволяє
читати `process.env` лише в `src/config`.

### Можливе групування (майже збігається з розділами `documentation/backend/configuration.md`)

| Папка           | Файли                                                                                  |
| --------------- | -------------------------------------------------------------------------------------- |
| корінь (ядро)   | `app`, `network`, `logging`, `health`, `response-validation`                           |
| `security/`     | `cors`, `csp`, `csrf`, `cookies`, `rate-limit`, `throttle-policies`                    |
| `auth/`         | `auth`, `session`, `mfa`, `webauthn`, `oauth`                                          |
| `storage/`      | `database`, `database-pool`, `redis`, `disk`                                           |
| `realtime/`     | `websocket`, `turn`                                                                    |
| `jobs/`         | `scheduler`, `audit-events-retention`, `notifications-retention`, `auth-token-cleanup` |
| `integrations/` | `mail`, `push`, `sentry`, `ai`, `support`                                              |

Неоднозначні файли: `auth-token-cleanup` (`auth/` чи `jobs/`), `throttle-policies` (`security/` чи
`auth/`; імпортує `auth` і містить політики `support`), `disk` (`storage/` чи ядро), `oauth` / `push`
(модуль, auth і інтеграція водночас). Чітких груп лише дві: `jobs/` і `security/`.

### Вартість

- **Імпорти:** 245 файлів (`#config/x.js` → `#config/<group>/x.js`) плюс відносні `../config/` у
  `src/scripts/` (`create-database`, `seed`, `mfa-keys-*`, `purge-llm-prompts`, `run-job`). Заміна
  механічна, але diff великий і конфліктний з будь-якою паралельною гілкою.
- **Документація:** 436 посилань на `backend/src/config/…` у 40 файлах (по 177 у
  `configuration.md` кожної мови).
- **Маніфести модулів:** `modules/{ai,oauth,push,sentry,support}/module.json` перелічують шляхи
  конфігів; `sentry` і `support` патчать за шляхом `config/csp.ts` і `config/throttle-policies.ts`
  (перевіряє `make verify-modules`).
- **Збірка:** `Dockerfile` (рядок ~156) копіює `src/config/database.ts` окремо, `drizzle.config.ts`
  імпортує `./src/config/database.ts`. Помилку тут ловить лише Docker-образ, не `make check`.
- **Інше:** згадка `config/auth.ts` у `.claude/skills/scheduled-job/SKILL.md`; ESLint-повідомлення
  лишається коректним.

### Ризики

- **Без barrel-файлів** (`index.ts` на групу): конфіг читає env під час імпорту, barrel
  `integrations/` затягнув би `ai` / `support` у базовий код — це ламає межу модулів у
  `layering.spec.ts` і профілі видалення модулів.
- **Ф4 ще триває:** модулі `oauth`, `push`, `sentry` виносяться, їхні маніфести змінюються —
  перенос конфігів зараз означає подвійну правку тих самих рядків.
- **Мала користь:** 31 файл з однозначними назвами, кожен відповідає своєму розділу документації;
  навігація за назвою вже працює, групування додає рівень шляху в ~370 імпортах.

### Рекомендація

Повне групування зараз не варте diff. Варіанти:

1. **Нічого не робити** (рекомендовано); за потреби вирівняти назви за префіксом (як уже
   `database-pool`, `*-retention`).
2. **Мінімально:** лише `jobs/` (4 файли, ~10 імпортерів); можливо, `security/` (~50 імпортерів).
3. **Повністю за таблицею — після Ф4**, одним механічним PR без змін логіки; доказ: `make check`,
   `make verify-modules`, `docker build` з `drizzle-kit migrate` в образі,
   `pnpm docs:build && pnpm docs:verify`. Має сенс, якщо в `config/` додасться ще 10–15 файлів.
