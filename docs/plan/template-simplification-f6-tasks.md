# Ф6: будівельні блоки фронтенду — task list

**Статус:** виконано 2026-12-16 (feat-462…471 і feat-428; відхилення й підсумок — розділ «Виконано» у плані); записів у `feature_list.json` ще немає. Номери `feat-462…471` — кандидати
(останній зайнятий — `feat-461`). Усі десять реєструються `not-started` одним планувальним PR у `dev`
(`docs/agents/workflow.md`: план може зареєструвати кілька фіч одразу; перед цим перевірити вільність номерів у
реєстрі, архіві й відкритих PR), а порядок виконання не збігається з порядком номерів. План і обґрунтування — розділ «Ф6» у
[`template-simplification-plan.md`](./template-simplification-plan.md); тут стан коду, порядок робіт, рішення і
критерії готовності. Шляхи й кількості — на момент написання, шукати за змістом.

## Стан на 2026-12-16 (`dev` @ `b702fd61`)

- **Курсорні списки на фронтенді — по одній ручній реалізації на екран.** `AdminUsersView.vue` (`loadUsers`,
  `nextCursor`, `loading` / `loadingMore`, повтор на `invalid_cursor`), `AdminHistoryOnlineView.vue`,
  `useAuditLogQuery.ts` (фільтри в query string + сторінки), `useActiveSessions.ts` (лічильник `generation`
  проти застарілої відповіді). Спільне — лише `utils/cursor-page.ts` (`isInvalidCursor`). Бекенд після Ф5 віддає
  всюди `{ items, nextCursor }` + розширення (`total`, `unreadCount`, `current`).
- **Інші списки:** `NotificationsView` і `useSupportChat` / `stores/support.ts` (чат: `before`, WS, oldest-first) —
  не в переліку плану; рішення в feat-464.
- **`utils/resource-state.ts` (149 рядків, `createResource` з TTL, abort, `pendingPromise`)** використовують
  лише `stores/push.ts` і `stores/support.ts`, не списки. Прибрати його можна тільки після їх міграції.
- **`utils/api.ts` (532 рядки)** — об'єкти `authApi`, `accountApi`, `adminUsersApi`, … поверх
  `callApi(contract, …)` (`utils/api-client.ts`, що не кидає: повертає `ApiResponse`); імпортують ~71 файл.
  Частина обгорток тонка (`callApi(contract, { params })`), частина несе логіку (`isSuccessfulResponse`,
  `INVALID_HISTORY_CURSOR`, `trim()` аргументів).
- **Форми:** кожна форма сама тримає `busy`, помилку верхнього рівня і помилки полів; `UiField` / `UiInput` /
  `UiSelect` є, шару над ними немає.
- **Таблиця:** `UiDataTable` немає; admin-екрани мають власну розмітку таблиці, порожній стан і «ще».
- **Адмінка:** `views/admin/admin-pages.ts` (`ADMIN_PAGES`) уже єдиний список для меню і гардів, але `label`
  англійською літерою в коді, а рядки екранів (`'Loading users...'`, `'Load more'`) не в i18n. Маршрути
  оголошені окремо в `router`.
- **i18n:** `locales/en.ts`, `pl.ts`, `uk.ts`; є лише окремі тести (`mode-palette-labels`, `notification-kinds`,
  `password-limits`), перевірки «ключ є в усіх локалях / не використаний» немає.
- **e2e:** 40 специ в `e2e/mock` перехоплюють `page.route('**/api/…')` вручну; є `fixtures.ts` з типізованими
  відповідями, перевіреними схемами (`src/__tests__/e2e-fixtures.spec.ts`).
- **Документація:** `documentation/{,en/}frontend/` — лише `architecture.md` і `index.md`. Skills:
  `backend-feature`, `background-job`, `scheduled-job`.

## Що змінено відносно плану

- Ф6 розбито на **10 фіч**; номери стабільні, **порядок виконання** (після рев'ю): **ADR + ядро (462) →
  `i18n:check` (463) → міграція списків (464) → `UiDataTable` (467) → `useApiForm` (466) → сторінки без
  `createResource` (465) → адмінка з `ADMIN_PAGES` + i18n (468) → розбиття `api.ts` (469) → `mockContract`
  (470, після feat-428) → туторіал, skill, генератор (471)**. `UiDataTable` стоїть одразу після міграції
  списків: він прибирає дубль розмітки тих самих екранів; `resource-state` іде після стабілізації ядра.
- `i18n:check` іде раніше, ніж у плані: наступні фічі додають і переносять ключі, і перевірка ловить
  розбіжність локалей одразу, а не в кінці.
- Розбиття `api.ts` стоїть після міграцій: вони й так змінюють імпорти, і обгорток, що відпали
  (`adminUsersApi.list` тощо; ті, що несуть логіку на кшталт `userId.trim()`, переносяться до власника), лишається менше.
- `mockContract` іде після feat-428 (специ `base` теж переписуються); у solo mode це один власник, тож
  порядок лише зафіксований, не конфліктний.

## Рішення власника (2026-12-16)

1. **Свої тонкі composables, без `@tanstack/vue-query`** (відкрите рішення 4 закрито). `callApi` уже повертає
   `ApiResponse` без throw, контракт дає типи входу й виходу; кеш між екранами шаблону не потрібен; нова
   залежність б'є по межах ADR 0005 і бюджету холодного старту `/login`. Фіксується в ADR 0010 (feat-462).
2. **Правило підрахунку «екран ≤ 5 логічних частин»:** рахуються view, composable (якщо є), запис маршруту, спека і набір
   локалей `en` / `pl` / `uk` як одна позиція. Виклик контракту й запис у `ADMIN_PAGES` не рахуються.
3. **Обов'язково мігрують лише чотири списки** (AdminUsers, AdminAuditLog, AdminHistoryOnline, активні сесії).
   **`stores/notifications.ts` (641 рядок: заповнення пропусків між сторінками, синхронізація `unreadCount`,
   захист від застарілих відповідей після `markRead` / `readAll`, панель і екран, зміна акаунта) і чат
   підтримки (`useSupportChat`, `stores/support.ts`) лишаються спеціалізованими.** Вони можуть брати спільне
   низькорівневе ядро запитів, лише якщо це справді скорочує код і не змінює їхніх регресійних тестів.
   (Уточнено рев'ю 2026-12-16: початкове «сповіщення — так» скасовано, бо універсальний `usePagedList`
   обріс би спецпараметрами.)

## Фічі

### feat-462: ADR 0010 + `useApiQuery` і `usePagedList`

- ADR `docs/adr/0010-frontend-data-layer.md`: рішення 1, межі (що composable робить, а що — ні), зв'язок з
  `callApi` і `ErrorReason`.
- `useApiQuery(contract, input)`: `data`, `error` (**структурований**: `message` із `getResponseMessage`, HTTP-код
  і `reason`; `useActiveSessions` відрізняє 503 від іншої помилки), `loading`, `refresh()`; тип входу — `CallInput<C>`
  з `utils/api-client.ts`;
  реактивний `input` (ref / getter) перезапускає запит; `AbortController` на кожен виклик; лічильник
  покоління — пізня відповідь не перезаписує нову; `enabled`.
- `usePagedList(contract, input)`: поверх того самого ядра; `items`, `nextCursor`, `hasMore`, `loading`,
  `loadingMore`, `loadMore()`, `reload()` (тихий — без скидання списку), `extras` (`total`, `unreadCount`, …
  як є у відповіді); `invalid_cursor` → один повтор першої сторінки (логіка з `isInvalidCursor`), без циклу;
  коротка або порожня сторінка **з** курсором лишає «ще» (випадок сесій).
- Місце: `src/composables/` (без `resource-state`); типи виводяться з контракту (`shared/contracts`), без `any`.
- **Таблиця поведінки `usePagedList`** (кожен рядок — тест; уточнює суперечність «помилка не стирає `items`» з
  поведінкою зміни фільтра):

    | Подія                                  | Поведінка                                       |
    | -------------------------------------- | ----------------------------------------------- |
    | Перше завантаження                     | `loading`                                       |
    | Зміна входу (фільтра)                  | скасувати попередній запит, почати нову вибірку |
    | Помилка нової вибірки                  | очистити результати попереднього фільтра        |
    | `reload()`                             | список лишається до відповіді                   |
    | Помилка `reload()`                     | показані дані лишаються                         |
    | Помилка `loadMore()`                   | дані лишаються, повтор можливий                 |
    | Подвійний `loadMore()`                 | один запит                                      |
    | `invalid_cursor`                       | один повтор першої сторінки                     |
    | Abort                                  | помилка користувачу не показується              |
    | `enabled = false`                      | активний запит скасовується                     |
    | Застаріла відповідь                    | не змінює жодного стану                         |
    | Зміна вибірки                          | `extras` попередньої вибірки очищаються         |
    | Наступна сторінка з дублікатами рядків | дублікати не показуються (за ключем рядка)      |

    `extras` зливаються поле за полем: поле, яке контракт дає лише на першій сторінці (`current` у сесіях),
    `loadMore()` не стирає, `null` чи відсутнє значення в наступній сторінці не перезаписує значення першої **лише для таких метаданих
    першої сторінки** (їх контракт перелічує поіменно); для решти полів `null` — валідне нове значення.
    Специфіку сесій (`current`, 503) лишає `useActiveSessions`.

- Тести (Vitest, без мережі): усі рядки таблиці; порожня сторінка **з** курсором; `loadMore()` з `current: null`
  лишає поточну сесію.
- **Бюджет:** `make check` (bundle graph, cold-start `/login`) зелений; composables не потрапляють у вхідний
  чанк `/login`, якщо їх там не використовують.

### feat-463: `i18n:check`

- Скрипт `pnpm --filter frontend i18n:check` (+ рядок у `make check`, `verify-makefile`). Суворість:

    | Перевірка                              | Результат                                        |
    | -------------------------------------- | ------------------------------------------------ |
    | Ключ є не в усіх локалях               | error                                            |
    | Статичний ключ у коді відсутній        | error                                            |
    | Різні параметри інтерполяції в локалях | error                                            |
    | Невикористаний ключ                    | warning; error — після перевірки `base` і `full` |
    | Нерозпізнаний динамічний ключ          | явний виняток із причиною в скрипті              |

    Динамічні ключі вже є (`NotificationItem.vue`, `AdminAuditLogView.vue`, `ActiveSessions.vue`,
    `MenuLinkItem.vue`); локалі модулів лишаються в `base`, коли UI модуля видалено, — перевірка працює в обох
    профілях.

- Тест самого скрипту на фікстурах; чистий запуск на `dev` — спершу виправити знайдені розбіжності в цій же фічі.
- Документація: рядок у `documentation/{,en/}frontend/architecture.md` і в `docs/agents/workflow.md`, якщо
  змінюється доказ.

### feat-464: міграція списків на `usePagedList`

- AdminUsers, AdminAuditLog (`useAuditLogQuery` лишає фільтри й query string, віддає `usePagedList` вхід),
  AdminHistoryOnline, `useActiveSessions` — чотири списки (рішення 3).
- Поведінка не змінюється: зберігаються всі поведінкові сценарії та assertions unit- і mock-e2e-спеків; **точку
  мокування можна адаптувати** (напр. `AdminUsersView.spec.ts` мокає `@/utils/api`); ручні `loading` / `loadingMore` /
  `nextCursor` / `generation` у цих місцях зникають.
- Приймання: ручної пагінації в цих чотирьох місцях немає: у цих файлах нема локального стану курсора, `loadingMore` і лічильника покоління (огляд diff і
  таблиця поведінки в тестах ядра; `grep nextCursor` не доказ, бо поле лишається у відповідях і сповіщеннях);
  рядки production LOC **разом із новим ядром** до й після — у evidence (загалом менше за початкові).

### feat-465: сторінки без `createResource`, видалити `resource-state.ts`

- Спершу регресійні тести гарантій наявного `createResource`: дедуплікація одночасних запитів, TTL (push 60 с,
  support 30 с) і примусове оновлення, скасування при reset / logout, очищення історії підтримки під час
  активного запиту (стара відповідь не повертає видалені повідомлення).
- Потім `stores/push.ts` і `stores/support.ts` переходять на `useApiQuery` (`staleTime` — параметр ядра) або на
  прості дії стору. Старий `createResource` виводиться з використання. Спільна логіка TTL, дедуплікації та
  скасування може лишитися в малій утиліті **лише за двох реальних споживачів**; інакше `resource-state.ts`
  видаляється.
- Модулі `push` і `support` не в `base`: перевірка `make new-project NAME=f6-check PROFILE=base` +
  `make verify-modules`.

### feat-466: `useApiForm(contract)`

- Контракт першої версії: `const { busy, formError, fieldErrors, submit, reset } = useApiForm(contract)`;
  `submit(input)` повертає **типізований результат**, успіх і специфічні сценарії обробляє компонент. У ядро не
  входять: черги збережень, reauth, автоповідомлення, навігація, керування сесією.
- Помилки полів — з `details.issues` (`ValidationIssue { path, message }`, `shared/errors/error-codes.ts`):
  `path === ''` і невідомий шлях → `formError`; немає `issues` → запасне повідомлення відповіді; `ErrorReason` —
  окрема категорія бізнес-помилок (не поле).
- **Reauth лишається поза `useApiForm`.** Обидва пілотні діалоги (`RoleChangeDialog.vue`, `MfaResetDialog.vue`)
  викликають `withReauth(() => adminUsersApi…)` (повторна автентифікація, повтор запиту, `signInAgain`).
  `submit(input, { around })` дозволяє компоненту обгорнути виклик (`around: run => withReauth(run)`); `busy`
  тримається протягом усього `around`, включно з діалогом reauth.
- Пілот — ці два діалоги. `useProfileSave` (черга, pending changes, власник) і `AccountPasswordSection` (reauth,
  сесія, WS) **не пілотні**: придатність абстракції для них оцінюється після пілота.
- Тести: busy, подвійний submit, `path === ''`, невідомий шлях, поле, `ErrorReason`, успіх скидає помилки;
  регресія діалогів: успішний reauth, скасування reauth, `signInAgain`, подвійний submit під час reauth.

### feat-467: `UiDataTable`

- `components/ui/UiDataTable.vue`: колонки (`key`, `label`, клас/вирівнювання), слот рядка і слоти комірок,
  стан завантаження (`UiSkeleton`), порожній стан (`UiEmptyState`), «ще» (`hasMore`, `loadingMore`,
  `@load-more`), доступність (`<table>`, `scope`, `aria-busy`), адаптивна розмітка; опис у
  `components/ui/README.md`. **Лише відображення:** без сортування, фільтрації, власних запитів, керування URL,
  вибору рядків, inline-редагування; працює незалежно від `usePagedList`.
- Перевести AdminUsers, AdminHistoryOnline, AdminAuditLog; mobile-розкладка зберігається (`mobile-layout.spec.ts`,
  `admin-tables.spec.ts` зелені).

### feat-468: адмінка з `ADMIN_PAGES` + рядки в i18n

- Маршрути адмін-екранів будуються з `ADMIN_PAGES` (поле `component` — динамічний `import()`, щоб лишилось
  розбиття чанків; `permission` у `route.meta`), ручні записи маршрутів прибрано. Модуль `support` зараз
  реєструє маршрути й пункти меню двома слотами (`modules/support/index.ts`, `module.json`): обидва зводяться до
  одного джерела; **імена маршрутів і `meta.permission` не змінюються**.
- Тести: модульного маршруту немає в `base`; немає дублікатів маршрутів; lazy-імпорти лишаються окремими чанками.
- `label` стає ключем i18n (`admin.pages.users`), рядки екранів (`Loading users...`, `Load more`, заголовки,
  помилки) — у три локалі; `i18n:check` чистий.
- `layering` / `modules.mjs` / bundle graph без змін у гарантіях; `make verify-modules` у `base` і `full`.

### feat-469: розбити `utils/api.ts`

- Правила (приклад: `adminUsersApi.list` робить `userId.trim()` — це не тонка обгортка):

    | Обгортка                                                                | Дія                                  |
    | ----------------------------------------------------------------------- | ------------------------------------ |
    | Лише делегує `callApi`                                                  | видалити, викликати контракт напряму |
    | Нормалізує аргументи                                                    | перенести до власника                |
    | Задає політику сесії або CSRF (`csrfRecovery`, `sessionAfter`)          | лишити в доменному API               |
    | Перетворює відповідь (`isSuccessfulResponse`, `INVALID_HISTORY_CURSOR`) | перенести до власника                |
    | Кілька незалежних споживачів і є логіка                                 | лишити спільною                      |

    `utils/api.ts` як єдиний файл видаляється; імпорти ~71 файлів правляться механічно, окремим першим комітом.

- Також: двомовні `documentation/{,en/}frontend/index.md` і `documentation/{,en/}shared/index.md` (посилання на
  `utils/api.ts`); `modules/{support,push,oauth}/module.json` посилаються на цей файл — оновити; двомовна
  `frontend/architecture.md`; `make verify-modules` у `base` і `full`.
- Приймання: `grep "@/utils/api'"` порожній; типи `SupportChatMessage` тощо — біля власників; `make check` і
  mock-e2e зелені.

### feat-470: `mockContract(page, contract, data)`

- `e2e/mock/mock-contract.ts`: метод і шлях беруться з контракту (`shared/contracts`) з урахуванням префікса
  API; відповідь типізована `ResponseOf<contract>` на етапі компіляції. Контракт у runtime — лише `{ method, path }`
  (ADR 0005), схем у клієнтські контракти **не додаємо**: відповідність фікстур схемам відповіді, як і для
  `fixtures.ts`, перевіряють окремі Vitest-тести (`src/__tests__/e2e-fixtures.spec.ts`);
  опції: статус, затримка, одноразовість, захоплення запиту для asserts.
- Перевести специ, що найбільше дублюють `page.route` (`page-scroll`, `notifications`, `admin-*`, `mfa`); решту —
  у наступних фічах за потреби, але нових ручних `page.route('**/api/…')` не додавати (правило в
  `documentation/frontend`, за можливості — ESLint-правило `no-restricted-syntax` для `e2e/mock`).
- **Залежність від feat-428** (профіль `base`, 40 червоних mock-специ, `not-started`): feat-470 стартує після
  неї — записати в `dependencies` рядка реєстру.

### feat-471: туторіал «Додати екран», skill `frontend-screen`, `pnpm gen:screen`

- `documentation/frontend/adding-a-screen.md` + `documentation/en/frontend/adding-a-screen.md` (frontmatter
  `sidebar`, twin у `TWINS`), сторінка пишеться з коду з GitHub-посиланнями; `docs:build && docs:verify`.
  Сторінки `documentation/{,en/}frontend/index.md` і `documentation/{,en/}shared/index.md`, що посилаються на
  `utils/api.ts`, оновлює feat-469 (у тому самому PR, що видаляє файл).
- `.claude/skills/frontend-screen/SKILL.md` (довгі секції — `references/`), `make verify-skills` зелений;
  джерело істини — сторінка туторіалу (як у `backend-feature`).
- `scripts/gen-screen.mjs` (`pnpm gen:screen <name>`) **парний до `gen:resource`** (`pnpm gen:resource products`
  → `pnpm gen:screen products`, ті самі правила іменування): екран бере вже згенеровані контракти
  list / create / get / update / remove. Перша версія — лише стандартний ресурс `gen:resource`; виведення форми
  з довільної схеми не робимо. Складається з view на `usePagedList` + `UiDataTable` + `useApiForm`, запису
  в `ADMIN_PAGES` або маршрут, ключів у трьох локалях, спек (unit і mock-e2e через `mockContract`); `--remove`,
  планування до виконання й відкат при збої — як `gen-resource`; тест `gen-screen.test.mjs`.
- **Метрика:** «≤ 5 логічних частин екрана» (рішення 2: view, composable, маршрут, спека, набір локалей), плюс
  вимірюється й записується фактична кількість файлів.
- **Наскрізний тест генерації** (приймання), два рівні:
    - mock-e2e (через `mockContract`): UI-сценарії списку й форми;
    - live (наявний `test:e2e:live`): `gen:resource products` → `gen:screen products` → міграція БД → відкрити
      список → створити запис → відредагувати → перезавантажити сторінку → зміни збережені →
      `gen:screen --remove products`.

    Також: згенерований екран проходить typecheck; локалі узгоджені (`i18n:check`); unit зелені; повторна генерація
    нічого не перезаписує; `--remove` повертає проєкт до початкового стану; усе — у `base` і `full`.

## Приймання Ф6

- Чотири перелічені екрани (AdminUsers, AdminAuditLog, AdminHistoryOnline, активні сесії) без ручної
  пагінації; `createResource` виведено з використання (`utils/resource-state.ts` видалено або лишилась мала утиліта з двома
  споживачами), `utils/api.ts` видалено.
- `i18n:check` у `make check`.
- Екран «список + редагування» — ≤ 5 логічних частин (фактична генерація `pnpm gen:screen`, кількість файлів
  записана).
- **Вимірювання результату** (значення до й після — в evidence останньої фічі):

    | Метрика                                                | Ціль                            |
    | ------------------------------------------------------ | ------------------------------- |
    | Ручна пагінація стандартних списків                    | 4 → 0                           |
    | Нові runtime-залежності                                | 0                               |
    | Ручне дублювання маршрутів адмінки                     | 0                               |
    | Відсутні ключі локалізації                             | 0                               |
    | Зміна розміру `/login` через невикористані блоки       | 0                               |
    | Production LOC мігрованих списків разом із новим ядром | менше за початкові              |
    | Новий стандартний екран                                | ≤ 5 логічних частин             |
    | Генерація екрана в `base` і `full`                     | проходить автоматичну перевірку |

- Для кожної фічі: `make check` чистий, `pnpm --filter frontend test:e2e` (UI), у `base` — `make new-project
NAME=f6-check PROFILE=base` + `make verify-modules`; золотий шлях перевірено вручну (адмін-списки: перша сторінка, «ще»,
  фільтр, застарілий курсор); докази — у `progress.md` і PR.
- Після останньої фічі: оновити шапку плану і блок «Ф6» (виконано), прибрати відкрите рішення 4.

## Ризики

- **Тиха зміна поведінки списків** (скидання скролу, «тихе» оновлення після дії, повтор при `invalid_cursor`) —
  тому feat-464 зберігає всі assertions спек, а e2e `page-scroll` / `query-scroll` лишаються доказом.
- **Власний фреймворк поверх Vue.** Найбільший ризик — `usePagedList`, `useApiForm` і генератор. Захист: таблиця
  поведінки (462), вузький контракт `useApiForm` (466), порівняння LOC разом із ядром (приймання).
- **Бюджет холодного старту `/login`.** Нові composables і `UiDataTable` імпортуються лише з екранів, що вже в
  ледачих чанках; перевіряється `make check`. Бюджет піднімають (рішення власника від 2026-12-10), а не
  вичавлюють байти.
- **Великий механічний diff feat-469** (~71 файл): окремий коміт без логіки, першим у фічі, щоб рев'ю бачило
  відмінність.
- **Модулі.** Усе, що торкається `support`, `push`, `oauth`, `pwa`, `themes`, `sentry`, не повинно
  імпортуватися з `base`-коду (`layering.spec.ts`, `modules.mjs`).
