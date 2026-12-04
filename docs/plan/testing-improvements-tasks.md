# Покращення тестування — покроковий task list

Джерело: [`docs/testing-analysis-2026-12-03.md`](../testing-analysis-2026-12-03.md) (розділи 3, 5). Зріз:
`dev` @ `2b6ab582`. Базовий шлях: `packages/`, якщо не вказано інше.

## Правила виконання

- Кожна фіча — один запис у `feature_list.json`, одна гілка від `origin/dev`, один PR у `dev`
  (правила `AGENTS.md`). Номери `feat-338…343` — пропозиція: перед реєстрацією перевірити наступний
  вільний номер у `git show origin/dev:feature_list.json`.
- Реєстрація: один PR у `dev` з короткої координаційної гілки додає записи хвиль 1–2 зі статусом
  `not-started`. Кожен старт — окремий PR, що ставить `in_progress`; закриття — PR «Mark feat-XXX
  done».
- Задача T\* закінчується зеленою вузькою перевіркою свого рівня. Кожна фіча має **критерій
  готовності** з аналізу; його результат записується в `feature-state/<feat-id>/progress.md` →
  Evidence of Completion.
- PR у `dev` проходять без GitHub Actions: докази — локальні. Фіча, що змінює
  `.github/workflows/**` (тут — feat-339), за правилом `AGENTS.md` («Branches and CI») перевіряє
  змінений workflow ручним запуском на своїй гілці (`gh workflow run <file> --ref <branch>`),
  зокрема сценарії збою з критерію готовності; посилання на прогони — у `progress.md`, потім в
  `evidence`. `make check` запускати послідовно, не паралельно в кількох worktree.
- Висновки, потрібні наступній фічі, не залишаються лише в `progress.md` (його видаляє PR «Mark
  feat-XXX done»): вони йдуть у постійне `evidence` запису або в `description` фічі, яка їх
  використає.
- Зміна складу `make check` оновлює його опис в `AGENTS.md` («Build, Test, and Development
  Commands»). Зміна `documentation/` — обидві локалі, `pnpm docs:build && pnpm docs:verify`.

## Порядок і залежності

| Хвиля | Фіча     | Назва                                        | Залежить від |
| ----- | -------- | -------------------------------------------- | ------------ |
| 1     | feat-338 | Хибнопозитивний тест `api-doc`               | —            |
| 1     | feat-339 | Діагностованість трьох live E2E прогонів     | —            |
| 1     | feat-340 | Перевірка Drizzle-схеми зі знімками міграцій | —            |
| 2     | feat-341 | Заборона `.only` і лінтинг тестів            | feat-338     |
| 2     | feat-342 | Coverage: переміряти, вирішити про пороги    | —            |
| 2     | feat-343 | Frontend unit-тести в `node`                 | —            |
| 3     | —        | Пропозиції, реєструються після хвиль 1–2     | хвилі 1–2    |

Фічі однієї хвилі незалежні (крім указаних залежностей) і можуть іти в будь-якому порядку. Першою
рекомендовано feat-338: дефект підтверджено порядком операцій у коді, а контроль тривіальний.

---

## Хвиля 0 · Реєстрація

### T0.1 · Записи в реєстрі

- [ ] Координаційна гілка від `origin/dev` (наприклад, `chore/register-testing-improvements`).
- [ ] Додати в `feature_list.json` записи feat-338…343: `status: "not-started"`, `owner`,
      `branch`, `dependencies` з таблиці вище, `description` з посиланням на цей файл і пункт
      аналізу (3.1–3.6).
- [ ] Закомітити `docs/testing-analysis-2026-12-03.md` і цей файл у тому ж PR.
- [ ] Додати в `AGENTS.md` («Branches and CI») правило про перевірку змін `.github/workflows/**`
      ручним запуском workflow на гілці фічі.
- [ ] PR у `dev`, мердж комітом злиття.

---

## Хвиля 1 · Дефекти, які приховують помилки

### feat-338 · Хибнопозитивний тест `api-doc` (аналіз 3.1)

Гілка: `fix/feat-338-api-doc-test`.

**Критерій готовності:** якщо прибрати `setPathPrefix` із мока, тест падає.

#### T1 · Старт

- [ ] PR у `dev`: feat-338 → `in_progress`.
- [ ] Гілка від `origin/dev`, `feature-state/feat-338/progress.md`; `./init.sh` зелений.

#### T2 · Відтворення

- [ ] `pnpm --filter api-playground test` — зафіксувати в `progress.md` рядок
      `TypeError: apiSettingsStore.setPathPrefix is not a function` зі `stderr` при зеленому
      результаті.

#### T3 · Виправлення тесту

- [ ] У `api-playground/src/stores/__tests__/api-doc.spec.ts` додати в мок
      `useApiSettingsStore` поле `setPathPrefix: vi.fn()` (одна спільна шпигунська функція, щоб її
      можна було перевірити).
- [ ] Асерти: `setPathPrefix` викликано один раз з очікуваним нормалізованим префіксом із фікстури;
      `store.error` після `fetchRoutes()` дорівнює `null`.
- [ ] У `stderr` прогону немає `TypeError`.

#### T4 · Контрольна перевірка

- [ ] Тимчасово прибрати `setPathPrefix` із мока → тест падає на асерті `store.error`; повернути.
      Результат обох прогонів — у `progress.md`.

#### T5 · Інвентаризація схожих випадків (без виправлення)

- [ ] Переглянути `stderr` повного прогону `api-playground` і `frontend` на інші `TypeError` /
      `Error` за зеленого результату. У межах feat-338 не виправляти.
- [ ] Список (файл, тест, повідомлення) — вхід для feat-341 (T6). Він має пережити закриття
      фічі: перенести його в `evidence` feat-338 у PR «Mark feat-338 done» і послатися на нього в
      `description` feat-341 у PR, що ставить їй `in_progress`.

#### T6 · Закриття

- [ ] `make check`; Evidence of Completion у `progress.md`; PR у `dev`; статус `review`.
- [ ] Після мерджу — PR «Mark feat-338 done» (зі списком з T5 в `evidence`).

### feat-339 · Діагностованість трьох live E2E прогонів (аналіз 3.2)

Гілка: `fix/feat-339-live-e2e-diagnostics`.

**Критерій готовності** (локально і в CI-прогоні на гілці фічі):

1. Падіння одного тесту базового набору — два інші набори все одно виконуються, публікуються три
   окремі артефакти звітів, прогін завершується з помилкою (job червоний).
2. Збій базової збірки — `live` і `live-passkey` пропускаються, незалежна збірка `live-prefix`
   стартує, прогін завершується з помилкою.
3. Без навмисних збоїв — усі три набори зелені, три артефакти.

#### T1 · Старт

- [ ] PR у `dev`: feat-339 → `in_progress`; гілка, `progress.md`, `./init.sh`.

#### T2 · Зафіксувати поточну поведінку

- [ ] Локально: тимчасове падіння одного тесту базового набору → `pnpm --filter frontend
test:e2e:live`; записати, що `live-passkey` і `live-prefix` не запускалися, і куди ліг звіт.
- [ ] Локально: збій підготовки (наприклад, недоступна БД) → записати, на якому етапі і з яким
      повідомленням падає `webServer`.

#### T3 · Окремі звіти

- [ ] `playwright.live.config.ts`, `playwright.live-passkey.config.ts`,
      `playwright.live-prefix.config.ts`: власний `reporter` з `html` і `outputFolder`
      `playwright-report/live`, `playwright-report/live-passkey`, `playwright-report/live-prefix`
      (за зразком `e2e-extra.yml` і конфігів `e2e-security`/`e2e-csp`).

#### T4 · Незалежні прогони локально

- [ ] Розбити `test:e2e:live` на окремі скрипти: збірка (`--build-only`), три набори, збірка з
      `API_PATH_PREFIX=v2/api` для `live-prefix`.
- [ ] Агрегатний `test:e2e:live` — скрипт у `scripts/` (логіка не в `package.json` і не в
      `Makefile`): збірка → базовий набір → passkey → збірка prefix → prefix; набір запускається,
      якщо його збірка успішна, навіть коли попередній набір упав; код виходу ненульовий, якщо
      впало хоч що-небудь.

#### T5 · CI (`.github/workflows/ci.yml`, job `e2e-live`)

- [ ] Кроки з `id`: `build`, `live`, `live-passkey`, `build-prefix`, `live-prefix`.
- [ ] Умови: набори базовий і passkey — `!cancelled() && steps.build.outcome == 'success'`;
      `build-prefix` — `!cancelled()`; `live-prefix` —
      `!cancelled() && steps.build-prefix.outcome == 'success'`.
- [ ] Жодного `continue-on-error` на кроках наборів.
- [ ] Три окремі кроки `upload-artifact` з `if: ${{ !cancelled() }}`, по одному на набір, з
      різними іменами (`playwright-live-report`, `playwright-live-passkey-report`,
      `playwright-live-prefix-report`) і шляхами `playwright-report/<набір>/` +
      `test-results/<набір>/`. Для пропущеного набору крок не падає
      (`if-no-files-found: ignore`), а відсутність артефакту відповідає пропуску.
- [ ] У коментарі до job записати: БД і сервер стартують у Playwright `webServer`, тож збій старту
      сервера в CI не відрізняється від падіння тестів.

#### T6 · Контрольна перевірка

- [ ] Локально: сценарії 1 і 2 критерію через агрегатний скрипт → очікувані набори виконані або
      пропущені, окремі звіти, код виходу ≠ 0.
- [ ] CI (обов’язково, частина приймання): на гілці фічі тимчасові коміти з навмисним збоєм і
      `gh workflow run ci.yml --ref <гілка>`:
    - сценарій 1 — падіння одного тесту базового набору;
    - сценарій 2 — збій кроку `build` (наприклад, тимчасовий `exit 1` перед збіркою);
    - сценарій 3 — без збоїв, після прибирання тимчасових комітів.
- [ ] Для кожного сценарію в `progress.md`: посилання на run, статус кожного кроку, список
      артефактів, підсумковий статус job.
- [ ] Прибрати тимчасові коміти (історія гілки без них перед PR).

#### T7 · Документація і закриття

- [ ] Оновити опис скриптів live E2E у `documentation/backend/testing.md`,
      `documentation/reference/scripts.md` і їхніх `en/` двійниках; `pnpm docs:build && pnpm
docs:verify`.
- [ ] `make check`; `pnpm --filter frontend test:e2e:live` (повний зелений прогін); Evidence з
      посиланнями на три CI-run з T6; PR; `review`; «Mark feat-339 done» (посилання на run — у
      постійному `evidence`).

### feat-340 · Перевірка Drizzle-схеми зі знімками міграцій (аналіз 3.3)

Гілка: `feat/feat-340-drizzle-drift-check`.

**Критерій готовності:** чистий checkout проходить; зміна схеми без міграції провалює перевірку;
обидва прогони залишають `backend/src/drizzle/migrations` без змін.

#### T1 · Старт

- [ ] PR у `dev`: feat-340 → `in_progress`; гілка, `progress.md`, `./init.sh`.

#### T2 · Скрипт перевірки

- [ ] Скрипт (наприклад, `backend/src/scripts/check-migration-drift.ts`):
    - копіює `src/drizzle/migrations` (теки з `migration.sql` і `snapshot.json`) у тимчасову теку;
    - пише тимчасовий конфіг drizzle-kit: `schema` — `src/database/schema.ts`, `out` —
      тимчасова копія, `dialect: 'postgresql'`, без `dbCredentials` (для `generate` БД не
      потрібна); перевірити, що конфіг не тягне `resolveDatabaseConfig()` і обов’язкові змінні
      середовища;
    - запускає `drizzle-kit generate --config <тимчасовий>`;
    - падає, якщо в копії з’явилася нова тека, і друкує її `migration.sql`;
    - звіряє хеш вмісту робочої теки міграцій до і після; прибирає тимчасові файли.
- [ ] pnpm-скрипт у `backend/package.json` і ціль `Makefile` з `## description`
      (`make verify-makefile`).

#### T3 · Контрольні прогони

- [ ] Чистий checkout — тричі поспіль: усі проходять (стабільність, без хибних розбіжностей).
- [ ] Тимчасово додати колонку чи індекс у `schema.ts` без міграції → перевірка падає і друкує SQL.
- [ ] Обидва сценарії: `git status` у теці міграцій чистий. Результати — у `progress.md`.

#### T4 · Включення в `make check`

- [ ] Якщо T3 стабільний — додати ціль у `check` і оновити опис `make check` в `AGENTS.md`.
- [ ] Якщо ні — ціль залишається окремою й **експериментальною**, і це **не задовольняє критерій
      готовності**: фіча не переходить у `review`. Причину нестабільності записати в
      `progress.md`; далі — виправити причину в межах фічі або перевести фічу в `blocked` з
      описом блокера.

#### T5 · Документація і закриття

- [ ] `documentation/backend/testing.md` (і `en/`): що перевіряє ціль і її обмеження — ручні SQL у
      міграціях (тригери `20261120113018_audit_events`) не порівнюються, їх покривають PG-тести.
      `docs:build`, `docs:verify`.
- [ ] `make check`; Evidence; PR; `review`; «Mark feat-340 done».

---

## Хвиля 2 · Посилення `make check` і вимірювання

### feat-341 · Заборона `.only` і лінтинг тестів (аналіз 3.5, 3.9 — `openapi/`)

Гілка: `chore/feat-341-test-lint`. Залежить від feat-338 (інакше guard `console.error` спрацює на
`api-doc`).

**Критерій готовності:** забутий `.only` в unit-, PG-, Redis- чи e2e-файлі валить `make check`.

#### T1 · Старт

- [ ] PR у `dev`: feat-341 → `in_progress`; гілка, `progress.md`, `./init.sh`.

#### T2 · `--allowOnly=false` у скриптах `test`

- [ ] `backend`, `frontend`, `landing`, `api-playground`: `"test": "vitest run --allowOnly=false"`.
      `vitest.config.ts` не змінювати; watch-скрипти (`test:unit`, `test:watch`) не чіпати.
- [ ] Контроль: тимчасовий `it.only` у unit-тесті → `make test` падає; у watch-режимі `.only`
      працює.

#### T3 · `no-focused-tests` для файлів, які `make check` не запускає

- [ ] Кореневий `eslint.config.ts`: `@vitest/eslint-plugin` (devDependency в корені) для
      `packages/backend/**/*.{spec,test}.ts`, зокрема `*.pg.test.ts` і `*.redis.test.ts`; правило
      `vitest/no-focused-tests: error`.
- [ ] `landing` і `api-playground`: те саме правило для їхніх Vitest-файлів.
- [ ] Playwright: перевірити, що `playwright/no-focused-test` (з `flat/recommended`) охоплює **всі**
      e2e-теки фронтенду (`e2e`, `e2e-live`, `e2e-security`, `e2e-csp`, `e2e-stale-build`,
      `e2e-visual`) і лендінгу; закрити прогалини в `files`.
- [ ] Контроль — тимчасовий `.only` окремо в кожному з файлів, `pnpm lint` (і отже `make check`)
      падає в кожному випадку:
    - backend `*.pg.test.ts`;
    - backend `*.redis.test.ts`;
    - один e2e-файл frontend (наприклад, у `e2e-live/`);
    - один e2e-файл landing;
    - один Vitest-файл `api-playground` і `landing`.

#### T4 · Політика `skip`

- [ ] Перевірити, що обрана конфігурація не спрацьовує на `describe.skipIf` (99 backend-файлів).
- [ ] Рішення щодо `vitest/no-disabled-tests` (вимкнено / `warn`) — записати в `progress.md`.

#### T5 · Інші правила — інвентаризація

- [ ] Тимчасово ввімкнути `expect-expect`, `no-identical-title`, `no-conditional-expect` як `warn`,
      порахувати спрацювання по пакетах.
- [ ] Увімкнути як `error` лише ті, де спрацювань немає або їх виправлено в межах кількох
      файлів; решту — у `progress.md` як окремі пропозиції.

#### T6 · Guard неочікуваного `console.error` — пілот в `api-playground`

- [ ] `setupFiles` в `api-playground/vitest.config.ts`: guard підміняє `console.error` **власною
      функцією, а не `vi.spyOn`**, і в `afterEach` валить тест, якщо були неочікувані виклики.
      Причина: 5 спеків пакета викликають `vi.restoreAllMocks()` у власному `afterEach`, а
      after-хуки Vitest виконуються у зворотному порядку реєстрації — шпигуна guard було б знято
      раніше, ніж він перевірить виклики.
- [ ] Явний дозвіл: тест або підміняє `console.error` власним `vi.spyOn(...).mockImplementation()`
      (виклики не доходять до guard), або викликає помічник на кшталт `allowConsoleError()`.
- [ ] Контрольні випадки (тимчасові тести, результат — у `progress.md`):
    - неочікуваний `console.error` валить тест;
    - явно дозволений виклик проходить;
    - тест з `vi.restoreAllMocks()` в `afterEach` і неочікуваним викликом усе одно падає.
- [ ] `unhandledRejection` не обробляти: Vitest уже завершує прогін із помилкою.
- [ ] Виправити або явно дозволити знайдені випадки (вхід — список з `evidence` feat-338).
- [ ] Поширення на `frontend` — окрема пропозиція в `progress.md` (з кількістю спрацювань).

#### T7 · Мертвий код

- [ ] Видалити `backend/src/openapi/` (`schemas.ts` — закоментований рядок, `spec.ts` порожній);
      перевірити відсутність посилань у `tsconfig*`, ESLint-конфігах і `documentation/`.

#### T8 · Документація і закриття

- [ ] `documentation/backend/testing.md` (і `en/`): `.only` заборонено скриптом `test` і лінтом;
      guard `console.error` в `api-playground`. `docs:build`, `docs:verify`.
- [ ] `make check`; Evidence (зокрема результати контролю T2, T3); PR; `review`; «Mark feat-341
      done».

### feat-342 · Coverage: переміряти, вирішити про пороги (аналіз 3.4)

Гілка: `chore/feat-342-coverage-baseline`.

**Критерій готовності:** нові бази опубліковані окремо для кожного пакета; зафіксовано, яка команда
застосовує пороги; штучно завищений поріг змушує цю команду повернути ненульовий код.

#### T1 · Старт

- [ ] PR у `dev`: feat-342 → `in_progress`; гілка, `progress.md`, `./init.sh`.

#### T2 · Історичний замір

- [ ] `make coverage` у поточній конфігурації — записати цифри backend і frontend як історичну базу
      «за завантаженими файлами».

#### T3 · Конфігурація `coverage`

- [ ] `backend/vitest.config.ts` і `frontend/vitest.config.ts`: `coverage.provider: 'v8'`,
      `include: ['src/**/*.{ts,vue}']` (для backend — `src/**/*.ts`), `exclude`:
      `**/*.{spec,test}.ts`, `**/__tests__/**`, `src/test-support/**`, `**/*.d.ts`,
      `src/drizzle/migrations/**`, barrel-файли `index.ts`, що лише реекспортують.
- [ ] Репортери залишаються в CLI-скриптах `test:coverage` (CI-артефакт не змінюється).

#### T4 · Нові бази

- [ ] `make coverage` → бази «весь `src/`» для backend і frontend (Statements / Branches / Functions
      / Lines) поруч з історичними з T2.
- [ ] `shared`: скрипт `test:coverage` (`node --test --experimental-test-coverage` після збірки,
      або `c8`) — **лише база**. `make coverage` і CI не запускають `shared`, тож поріг для нього в
      цій фічі не вводиться; це записати в `progress.md` і документації.
- [ ] Окремо: backend PG- і Redis-набори з coverage. `vitest.pg.config.ts` і
      `vitest.redis.config.ts` успадковують базовий конфіг, тож задати їм окремі
      `coverage.reportsDirectory` (`coverage-pg/`, `coverage-redis/`); unit лишається в
      `coverage/`, і CI-артефакт не змінюється. Запуск з `PG_TEST_URL` / `REDIS_TEST_URL`.
- [ ] Для критичних модулів (`rate-limit`, `mfa`, leases планувальника, `csrf-guard`) — таблиця
      покриття **гілок** з **окремими значеннями** unit, PG і Redis (без об’єднання звітів).
      Об’єднаний відсоток не потрібен для рішення в T6; якщо знадобиться — окрема пропозиція.

#### T5 · Рішення про пороги (вирішує власник)

- [ ] Варіанти: (а) coverage-прогін у `make check` — пороги діють на кожен PR у `dev`, `make check`
      повільніший (заміряти, на скільки); (б) пороги лише в CI — діють на релізному PR.
- [ ] Записати рішення в `progress.md` і в `documentation/backend/testing.md`.

#### T6 · Пороги

- [ ] Глобальні `thresholds` на 2–3 пункти нижче нових баз, окремо для backend і frontend;
      застосувати там, де вирішено в T5.
- [ ] Контроль: тимчасово завищити поріг (наприклад, `lines: 99`) → обрана в T5 команда повертає
      ненульовий код; повернути. Результат — у `progress.md`.
- [ ] Пороги на окремі теки — не вводити в цій фічі; висновок з таблиці T4 — у `progress.md`.

#### T7 · Документація і закриття

- [ ] `documentation/backend/testing.md` і `en/`: замінити «~74 % / ~51 %» на нові бази з датою,
      описати методику (`include`) і де діють пороги. `docs:build`, `docs:verify`.
- [ ] `make check`; `make test-pg`, `make test-redis` з кількістю виконаних/пропущених (бо T4 їх
      запускає); Evidence; PR; `review`; «Mark feat-342 done».

### feat-343 · Frontend unit-тести в `node` (аналіз 3.6)

Гілка: `perf/feat-343-frontend-node-env`. Механізм обрано до реєстрації: анотація
`// @vitest-environment node` у кожному перенесеному файлі (аналіз 3.6 допускає її як альтернативу
`projects`). `frontend/vitest.config.ts` не змінюється, тож залежності від feat-342 немає.

**Критерій готовності:** медіана тривалості кількох прогонів до і після, кількість зібраних тестів
не змінилася.

#### T1 · Старт

- [ ] PR у `dev`: feat-343 → `in_progress`; гілка, `progress.md`, `./init.sh`.

#### T2 · Базовий замір

- [ ] 5 прогонів `pnpm --filter frontend test` → медіана `Duration`, кількість файлів і тестів.

#### T3 · Механізм вибору середовища

- [ ] Перевірити на одному файлі, що анотація `// @vitest-environment node` перемикає середовище
      (наприклад, `typeof document === 'undefined'` у тимчасовому асерті).
- [ ] Якщо під час роботи виявиться, що анотацій потрібно надто багато і `projects` дає
      відчутну перевагу, — не змінювати механізм у цій фічі, а записати пропозицію в `progress.md`
      (вона залежатиме від feat-342).

#### T4 · Відбір кандидатів

- [ ] Список спеків без `document`, `window`, `localStorage`, `sessionStorage`, `navigator`,
      `mount(` і без імпорту `.vue` (grep + ручний перегляд). 11 файлів у `utils/` і `stores/`,
      що звертаються до DOM чи Web Storage, — не кандидати.
- [ ] Переносити **по файлу**; кожен перенесений файл проходить в `node`.

#### T5 · Повторний замір і закриття

- [ ] 5 прогонів → медіана; кількість файлів і тестів збігається з T2. Таблиця «до/після» — у
      `progress.md`.
- [ ] Якщо виграш незначний — зафіксувати це і все одно закрити фічу з даними (або `cancelled` з
      причиною в `evidence`, якщо зміни відкочено).
- [ ] `make check`; Evidence; PR; `review`; «Mark feat-343 done».

---

## Хвиля 3 · Пропозиції (реєструвати після хвиль 1–2)

Записи в реєстрі для цих пунктів не створюються, доки не закрито хвилі 1–2. Для кожного перед
реєстрацією — короткий опис обсягу й критерію готовності.

- [ ] **Cross-browser smoke модалок входу (аналіз 3.8).** Кілька сценаріїв модалок входу (фокус,
      клавіатура, закриття) в WebKit і Firefox через `test.use({ browserName })` у проєкті `mock`,
      за зразком `install-app-webkit.spec.ts`.
- [ ] **axe на ключових екранах (аналіз 3.8).** `@axe-core/playwright`: сторінка входу, одна модалка,
      один авторизований екран, лендінг. Розширення на 16 екранів `visual.spec.ts` — після оцінки
      кількості знахідок.
- [ ] **Гарантії `prod-smoke.sh` (аналіз 3.7).** Визначити, що він має гарантувати; за потреби
      додати асерти на CSP / `upgrade-insecure-requests` і запис-читання об’єкта в S3; потім job на
      релізному PR `dev` → `main`.
- [ ] **Нічний прогін `dev` (аналіз 3.7).** Не реєструвати без даних: у кожному релізному PR
      записувати інтеграційні регресії, які дійшли до релізу попри локальні перевірки. Якщо вони
      повторюються — фіча з `ref: dev` і винятком у `AGENTS.md`.
- [ ] **Тести за відсутніми сценаріями (аналіз 3.9).** Спершу аналіз неперевірених сценаріїв
      (гарди `router/index.ts`, переходи стану `stores/user.ts`, WS-контролери, адмінські екрани
      `AdminHistoryOnlineView.vue`, `AdminUserOnlineView.vue` і `AdminLayout.vue`, live E2E зі
      stub-провайдерами S3 / LLM / OAuth); фічі — за результатами. Окремий спек для кожного
      кандидата не обов’язковий.

## Поза планом (P3, оцінювати окремо)

Linux-еталони visual regression у CI (3.10), заміна `waitForTimeout` (3.11), property-based і
mutation testing (3.12).

### Пропозиція: `pool: 'vmThreads'` для frontend unit-тестів (відкладено 2026-12-04)

Джерело: повторний аудит після feat-343/346. У звіті Vitest `environment` займає ~55–59 %
(jsdom заново піднімається для кожного файлу), самі тести — ~20 %. У `vmThreads` модуль jsdom
вантажиться раз на воркер, а для файлу створюється лише новий VM-контекст.

Чому відкладено:

- Відсотки Vitest — підсумований CPU-час воркерів, не wall-clock: увесь локальний прогін frontend
  триває ~10 с (feat-346), тож навіть велике скорочення `environment` дає секунди.
- `pnpm -r test` запускає пакети паралельно, і `make check` та CI-job `quality` упираються в
  backend (~64 с проти ~29 с frontend), тож на них прискорення frontend майже не впливає. Виграє
  лише окремий `pnpm --filter frontend test`.
- Ризики VM-пулів: витоки пам'яті між файлами (`vmMemoryLimit`), `instanceof` між реалмами
  (`Error`, `Buffer`, `URL` з вбудованих модулів Node), інша семантика глобалів — зокрема guard
  `console.error` (feat-347), що підміняє `console` і `node:console`. Поломка може бути тихою.
- Інші важелі не вичерпано: `happy-dom`, `isolate: false` для node-спеків, перенесення решти
  DOM-незалежних спеків у `node`.

Якщо повернутися — фіча-експеримент за методикою feat-346: 5 почергових пар «до/після» під
`caffeinate -i` локально і прогін у CI (2 воркери); кількість файлів і тестів незмінна; контрольні
випадки guard (feat-347) проходять у `vmThreads`; пікова пам'ять заміряна. Критерій наперед: виграш
wall-clock < ~20 % або потреба правити тести під пул — `cancelled` з даними в `evidence`.
Пріоритет нижчий за хвилю 3 і за швидкодію backend-набору, який визначає тривалість `make check`.
