# Прокрутка у вікні (feat-350) — покроковий task list

Джерело: [`window-scroll-plan.md`](./window-scroll-plan.md) (рішення Р1–Р8, «Гарантії шаблону»,
«Тести»). Зріз: `dev` @ `0014c03e`. Базовий шлях: `packages/frontend/`, якщо не вказано інше.
Номери рядків — на момент написання, шукати за змістом.

## Правила виконання

- Одна фіча `feat-350`, одна гілка `refactor/feat-350-window-scroll` від `origin/dev`, один PR
  у `dev` (правила `AGENTS.md`). Старт — окремий PR, що ставить `in_progress`; закриття — PR
  «Mark feat-350 done».
- Кожна задача T\* — окремий коміт (або кілька), що закінчується зеленою вузькою перевіркою,
  вказаною в задачі. Виняток — T4 і T5: між ними прокрутка тимчасово зламана (CSS уже
  перемкнено на вікно, відновлення ще ні), тож e2e прокрутки має бути зеленим після T5, а не
  після T4.
- Тест пишеться перед кодом там, де поведінка нова (T2, T3, T6–T9): спершу червоний тест,
  потім код.
- Висновки, які треба зберегти (підтримка `pointerdown` зі смуги прокрутки в рушіях,
  відновлення після reload, scroll anchoring у Playwright-WebKit), записуються в
  `feature-state/feat-350/progress.md`, а перед закриттям — у документацію (T11) і в `evidence`.
- `make check` запускати послідовно, не паралельно в кількох worktree.

## Порядок

| #   | Задача                                                                                           | Рішення плану | Залежить від |
| --- | ------------------------------------------------------------------------------------------------ | ------------- | ------------ |
| T0  | Старт: реєстр, гілка, базова лінія                                                               | —             | —            |
| T1  | e2e у трьох рушіях: проєкти `mock-firefox`, `mock-webkit`                                        | «Тести»       | T0           |
| T2  | `findHashTarget`: id, декодований один раз                                                       | Р5            | T0           |
| T3  | `scroll-restore.ts`: очікування й скасування (без обв'язки)                                      | Р4            | T2           |
| T4  | Перемикання CSS: вікно, `sticky`-шапка, `ownScroll`                                              | Р1–Р3, Р8     | T0           |
| T5  | Обв'язка роутера, відступ якоря, інтеграційні регресії, видалення `main-scroll.ts`, e2e на вікно | Р4, Р5        | T1, T3, T4   |
| T6  | Закріплені елементи, MFA-перехід на `#security`                                                  | Р5            | T5           |
| T7  | Модальні вікна: `Teleport` і блокування за стеком                                                | Р6            | T5           |
| T8  | Друк                                                                                             | Р7            | T4           |
| T9  | Нові e2e: query-записи, `#1abc`, ручна прокрутка, reload, смуга прокрутки                        | Р4, Р5        | T5, T6, T7   |
| T10 | `e2e-visual`                                                                                     | —             | T4–T8        |
| T11 | Документація й коментарі                                                                         | усі           | T5–T9        |
| T12 | Фінальні перевірки, evidence, `review`                                                           | —             | усі          |
| T13 | Після мерджу: «Mark feat-350 done»                                                               | —             | T12          |

T1, T2 і T4 незалежні між собою (T3 — після T2). Після T5 задачі T6, T7 і T8 незалежні між собою (T8 потребує лише T4).

---

## T0 · Старт

- [ ] `git fetch`, `git show origin/dev:feature_list.json`: `feat-350` — `not-started`,
      залежностей немає.
- [ ] Координаційна гілка (наприклад, `chore/feat-350-start`) від `origin/dev`: `feat-350` →
      `in_progress`; PR у `dev`, мердж.
- [ ] Гілка `refactor/feat-350-window-scroll` від `origin/dev`.
- [ ] `feature-state/feat-350/progress.md` і `session-handoff.md`.
- [ ] `./init.sh` зелений; інакше записати збій у `progress.md` і зупинитися.
- [ ] Базова лінія в `progress.md`:
    - кількість тестів `pnpm --filter frontend test` і `pnpm --filter frontend test:e2e`
      (по проєктах) і тривалість `test:e2e`;
    - `pnpm --filter frontend exec playwright test --list --project mock` — скільки сценаріїв
      у `page-scroll`, `app-header`, `account-layout`, `admin-tables`, `admin-staff-mfa`;
- [ ] Еталони `e2e-visual` на базовому коміті: `pnpm --filter frontend test:visual
--update-snapshots`. Знімки локальні (`e2e-visual/__screenshots__/` у `.gitignore`), тож
      T10 порівнює **на тій самій машині**; машину й ОС записати в `progress.md`.

**Перевірка:** `init.sh` зелений, базова лінія й еталони `e2e-visual` записані.

## T1 · e2e у трьох рушіях

Файли: `playwright.config.ts`.

- [ ] Винести спільні налаштування проєкту `mock` (`baseURL`, `timeout`, `actionTimeout`) у
      константу; додати проєкти `mock-firefox` (`devices['Desktop Firefox']`) і `mock-webkit`
      (`devices['Desktop Safari']`).
- [ ] `testMatch` нових проєктів — список файлів прокрутки (константа `SCROLL_SPECS`):
      `mock/page-scroll.spec.ts`, `mock/app-header.spec.ts`, `mock/account-layout.spec.ts`,
      `mock/admin-tables.spec.ts`, `mock/admin-staff-mfa.spec.ts`,
      `mock/modal-scroll-lock.spec.ts`, `mock/query-scroll.spec.ts` (останні два з'являться в
      T7 і T9; відсутній файл `testMatch` не ламає).
- [ ] Прогнати поточні сценарії на нових проєктах **до** змін прокрутки. Що падає у Firefox /
      WebKit через рушій, а не через прокрутку — записати в `progress.md` і виправити тест, а
      не позначати `skip`. Що падає через `.app-main` — очікувано, виправляється в T5.
- [ ] Переконатися, що `webServer` проєкту `mock` спільний для трьох проєктів (один порт, одна
      збірка `dist-e2e-mock`).

**Перевірка:** `playwright test --list` показує кожен **наявний** файл `SCROLL_SPECS`
(`page-scroll`, `app-header`, `account-layout`, `admin-tables`, `admin-staff-mfa`) у `mock`,
`mock-firefox` і `mock-webkit`; решта `mock/**` — лише в `mock`. Повний список, разом з
`modal-scroll-lock` і `query-scroll`, перевіряється в T9.

## T2 · `findHashTarget`

Файли: `src/utils/scroll-to-hash.ts`, `src/utils/__tests__/scroll-to-hash.spec.ts`.

- [ ] Тести (червоні) через справжній роутер (`createRouter` + `createMemoryHistory`,
      `router.resolve(url).hash.slice(1)`):
    - `#1abc` → елемент з `id="1abc"`;
    - `#%D1%81%D0%B5%D0%BA` → `id="сек"`;
    - `#100%25` → `id="100%"`;
    - `#phase%252Ftwo` → `id="phase%2Ftwo"` (не `phase/two`);
    - порожній id → `null`; жодного `URIError`.
- [ ] `export function findHashTarget(id: string, root = document): HTMLElement | null` —
      `getElementById`, без `querySelector` і без `decodeURIComponent`.
- [ ] `scrollToHash` приймає id (або hash і сам знімає `#`), шукає через `findHashTarget`;
      чекання з `cancelled` лишається. Оновити виклики: `router/index.ts`,
      `UserAccount.vue:51` (`route.hash.slice(1)`).
- [ ] Старі тести: стаб `root` у `scroll-to-hash.spec.ts` і в `main-scroll.spec.ts` має лише
      `querySelector` — замінити на `getElementById` (або справжній `document` jsdom).
      `main-scroll.spec.ts` ще живий до T5 і має лишатися зеленим.

**Перевірка:** `pnpm --filter frontend test -- scroll-to-hash main-scroll` (обидва набори);
`/account#sessions` у `page-scroll.spec.ts` (проєкт `mock`) зелений — прокрутка ще в
`.app-main`, змінився лише пошук.

## T3 · `scroll-restore.ts`

Файли: `src/router/scroll-restore.ts`, `src/router/__tests__/scroll-restore.spec.ts`.
Модуль ще ніде не підключено; залежності (вікно, документ, спостерігач вмісту, час)
передаються параметрами, щоб тести не залежали від jsdom-розкладки.

- [ ] Перенести регресійні тести з `src/utils/__tests__/main-scroll.spec.ts` (на вікно, не на
      `.app-main`), до коду:
    - нова сторінка → `{ top: 0 }`; `ownScroll` → `false`;
    - лише query з тим самим шляхом і hash, `push` і `replace` → `false`;
    - `/q?sort=name#results` → `/q?sort=date#results` → `false`; `#results` → `#filters` →
      якір;
    - `savedPosition` стоїть перед правилом для query;
    - «Назад» з достатньою висотою → одразу позиція; з недостатньою → після зростання вмісту;
      після 3000 мс → наявний максимум; поки чекаємо — жодних часткових `scrollTo`;
    - якір без елемента після 3000 мс → `{ top: 0 }`; відступ — `scroll-margin-top` елемента;
    - скасування з `beforeEach`: старе очікування → `false`;
    - намір користувача: `wheel`, `touchstart`, клавіша прокрутки поза полем → скасовує;
      клавіша в `input`/`textarea`/`contenteditable` → ні; `pointerdown` поза
      `clientWidth`/`clientHeight` `documentElement` → скасовує, усередині → ні;
    - подія `scroll` без вводу (anchoring, фокус) → **не** скасовує;
    - **очікування якоря** скасовується так само, як очікування позиції (новою навігацією й
      наміром користувача) — перенесення `main-scroll.spec.ts:242`;
    - **прибирання:** після успіху, тайм-ауту й скасування не лишається таймерів
      (`vi.getTimerCount() === 0`) і спостерігачів (`disconnect` викликано для
      `ResizeObserver` і `MutationObserver`);
    - **зростання вмісту відновлює позицію до тайм-ауту:** документ спершу нижчий за
      `savedPosition.top + innerHeight`, потім вміст росте → позиція застосована до 3000 мс
      (фейкові таймери; висоти — через інжектовану функцію діапазону).
- [ ] API модуля (орієнтир):
      `createScrollRestore({ win, doc, watchContent, waitMs })` →
      `{ behavior(to, from, savedPosition), cancel(), listenUserIntent(): () => void }`.
      `behavior` — функція для `scrollBehavior`, порядок перевірок — Р4 (1–5).
- [ ] Логіку поколінь і спостерігач вмісту перенести з `main-scroll.ts`;
      `backForwardTracker` і карту позицій — не переносити.
- [ ] **Що вимірює спостерігач.** Нинішній `watchContentOf` порівнює
      `main.scrollHeight - main.clientHeight` самого контейнера. Просто замінити `.app-main` на
      `#app` не можна: з `min-height: 100dvh` висота й `scrollHeight` `#app` ростуть разом, а
      різниця лишається нулем. Вимірювати **діапазон прокрутки документа**:
      `document.documentElement.scrollHeight - window.innerHeight` (функція `scrollRange()`, у
      тестах — інжектована). Спостерігати: `ResizeObserver` на `#app` і його дочірніх коренях
      (як зараз) + `MutationObserver` на піддереві `#app`; на кожен сигнал порівнювати
      `scrollRange()` з попереднім.

**Перевірка:** `pnpm --filter frontend test -- scroll-restore`; `pnpm typecheck`, `pnpm lint`.

## T4 · Перемикання CSS

Файли: `src/styles.css:340-350`, `src/App.vue:237-275`, `src/components/AppHeader.vue:136`.

- [ ] `html`, `body`: прибрати `height: 100dvh`, `overflow: hidden`,
      `overscroll-behavior: none`; `html { scrollbar-gutter: stable }`.
- [ ] `#app`: `min-height: 100dvh`, без `overflow: hidden`.
- [ ] `.app-container`: без `overflow: hidden` (якщо з'явиться горизонтальне переповнення —
      `overflow-x: clip`); змінна `--app-header-offset`: `var(--header-height)` за замовчуванням,
      `0` з класом `.app-container--no-header` (ставить `App.vue`, коли `header === null`).
- [ ] `.app-main`: лише `flex: 1` (без `min-height: 0`, `overflow-*`, `overscroll-behavior`,
      `-webkit-overflow-scrolling`); `data-testid="app-main"` лишається.
- [ ] `.app-main--own-scroll`: `display: flex`, `flex-direction: column`, `overflow: hidden`,
      `height: calc(100dvh - var(--app-header-offset))`.
- [ ] `.app-header`: `position: sticky; top: 0` замість `relative`.
- [ ] `UiReadingPage.vue:31`: `min-height: 100%` більше не має висоти предка — замінити на
      `min-height: calc(100dvh - var(--app-header-offset))` або прибрати, якщо коротка сторінка
      й так не прокручується (сценарій `/terms`).
- [ ] Пошук `100%`-висот, що спиралися на висоту `.app-main`:
      `grep -rn "height: 100%" src --include=*.vue` — переглянути кожну поза `ownScroll`.

**Перевірка:** `make check` зелений (unit не залежать від розкладки). e2e прокрутки ще
червоні — очікувано до T5. Вручну в `pnpm dev`: `/account` прокручує вікно, шапка закріплена;
`/support`, `/admin/users` — вікно не прокручується.

## T5 · Обв'язка роутера, видалення `main-scroll.ts`, e2e на вікно

Файли: `src/router/index.ts:174-215`, `src/utils/main-scroll.ts`,
`src/utils/__tests__/main-scroll.spec.ts`, `e2e/mock/{page-scroll,app-header,account-layout,notifications}.spec.ts`.

- [ ] `createRouter({ history, routes, scrollBehavior: restore.behavior })`;
      `router.beforeEach(() => restore.cancel())` — **першим** глобальним guard'ом, на місці
      нинішнього `router.beforeEach` прокрутки (`router/index.ts:206`, перед
      `redirectWithoutUrlToken` і guard'ом авторизації), щоб скасування не чекало `waitForApp()`.
- [ ] `restore.listenUserIntent()` один раз при створенні роутера (як зараз
      `listenUserScroll`).
- [ ] Відступ якоря (перенесено з T6, бо чинний e2e `/account#sessions` уже перевіряє, що
      секція не під шапкою): для `.app-main [id]` —
      `scroll-margin-top: calc(var(--app-header-offset) + var(--space-4))`.
- [ ] **Інтеграційні регресії — умова видалення старого набору.** До видалення
      `main-scroll.spec.ts` у `src/router/__tests__/scroll-integration.spec.ts` (справжній
      `createRouter` + `createWebHistory`, jsdom, `scrollBehavior` з `scroll-restore.ts`,
      `history.back()` / `forward()` з очікуванням `popstate`) мають бути зелені.

    **Підготовка jsdom** (інакше тест падає через середовище за правильної реалізації):
    `window.history` у jsdom не має `scrollRestoration`, а vue-router зберігає координати
    лише при `history.scrollRestoration === 'manual'` (`computeScrollPosition`) і сам ставить
    `manual` тільки якщо властивість існує (`vue-router.js:1177`). Тому в `beforeEach` тесту:
    - **до** `createRouter` визначити `history.scrollRestoration` як записувану властивість
      зі значенням `'manual'` (`Object.defineProperty`, `configurable: true`);
    - jsdom сам не змінює `scrollY` / `pageYOffset`: тест задає їх перед кожною навігацією
      (`Object.defineProperty` на `window` або стаб `window.scrollTo`, що їх оновлює), щоб
      записи мали 400 і 900;
    - в `afterEach` прибрати обидва визначення.

    Сценарії:
    - **query-записи:** `/q?page=1` (позиція 400) → `push /q?page=2` (позиція 900) → «Назад» —
      адаптер отримує `savedPosition.top === 400`; «Вперед» — `900`;
    - **«Назад» із редиректом:** guard перенаправляє popstate-навігацію → `savedPosition`
      немає, сторінка згори (з `main-scroll.spec.ts:510`);
    - **«Назад» під час незавершеного `push`:** `push` стоїть в асинхронному guard, «Назад»
      його скасовує → «Назад» отримує свій `savedPosition` (з `main-scroll.spec.ts:524`);
    - **межа guard'ів:** навігація, що стоїть у глобальному `beforeEach`, скасовує старе
      очікування; навігація, заблокована в `beforeRouteLeave` компонента, — **ні** (фіксує
      задокументовану межу Р4);
    - **ручна прокрутка до появи даних:** `wheel` під час очікування → позиція не
      застосовується, коли вміст виріс.

- [ ] Лише після цього: прибрати `createMainScroll`, `backForwardTracker`,
      `listenUserScroll`, `beforeEach` / `afterEach` прокрутки; видалити `main-scroll.ts` і
      `main-scroll.spec.ts`. Перед видаленням — звірити кожен `it(` старого набору з T3 або
      інтеграційним набором (таблиця «старий тест → новий» у `progress.md`).
- [ ] e2e: хелпер `main(page)` → функції вікна в спільному `e2e/mock/scroll-helpers.ts`:
      `scrollY(page)`, `scrollTo(page, y)`, `wheel(page, dy)`. Замінити в
      `page-scroll.spec.ts`, `app-header.spec.ts`, `account-layout.spec.ts`,
      `notifications.spec.ts:172`. Зміст сценаріїв не змінювати.
- [ ] `page-scroll.spec.ts`: `/support` — `window.scrollY === 0` після прокрутки чату;
      `/account` — шапка `boundingBox().y === 0` після прокрутки.
- [ ] Сповіщення «Назад» (`page-scroll.spec.ts:227-378`) — розділити гарантії **тут**, а не в
      T9, бо T5 вимагає зеленого `page-scroll.spec.ts` у трьох рушіях:
    - координата, три рушії: без нових рядків `scrollY` після «Назад» = збережений ±10px;
    - видимий рядок (`notification-N` і його відстань від верху вікна ±10px після вставки
      нових рядків) — лише там, де рушій має scroll anchoring: перевірка
      `CSS.supports('overflow-anchor', 'auto')` у сторінці, інакше `test.skip` **саме цих**
      сценаріїв з посиланням на задокументоване обмеження. Результат по рушіях — у
      `progress.md`.
- [ ] `admin-tables.spec.ts` (сценарій заголовків колонок, який уже прокручує таблицю) —
      додати `window.scrollY === 0` після прокрутки.

**Перевірка:** `pnpm --filter frontend test` (зокрема `scroll-integration`); `pnpm --filter
frontend exec playwright test --project mock --project mock-firefox --project mock-webkit`
зелений для наявних файлів `SCROLL_SPECS`, зокрема `/account#sessions` під шапкою;
`grep -rn "main-scroll\|createMainScroll\|backForwardTracker" src` порожній.

## T6 · Закріплені елементи, MFA-перехід

Файли: `src/views/UserAccount.vue`, `src/utils/staff-mfa.ts`, unit-тести нижче,
`e2e/mock/admin-staff-mfa.spec.ts`, `e2e/mock/account-layout.spec.ts`,
`documentation/backend/mfa.md:98`, `documentation/en/backend/mfa.md:98`. Відступ якоря вже
зроблено в T5.

- [ ] `.account-nav`: `top: calc(var(--app-header-offset) + var(--space-4))`.
- [ ] `grep -rn "position: sticky" src` — кожен поза `ownScroll`-контейнером перевести на
      `--app-header-offset`; `admin.css:42` не чіпати.
- [ ] e2e (червоний): `/account?reason=mfa_required#security` — секція `#security` у вікні,
      її верх на `--app-header-offset + --space-4` (±2px).
- [ ] `staff-mfa.ts:14`: `/account?reason=${reason}#security`; `UserAccount.vue:33-43`:
      прибрати `section`-гілку з `scrollIntoView`; `staffMfaReason` читає лише `reason`.
- [ ] `admin-staff-mfa.spec.ts`: очікувані адреси `/\/account\?reason=…#security$/` і
      перевірка, що секція під шапкою.
- [ ] Unit-тести зі старою адресою: `src/utils/__tests__/staff-mfa.spec.ts`,
      `src/views/admin/__tests__/admin-pages.spec.ts`,
      `src/composables/__tests__/useAccessSync.spec.ts` — очікувані URL;
      `src/utils/__tests__/navigation-target.spec.ts:157` (довільна адреса `back`, оновити для
      узгодженості); коментар `src/views/__tests__/UserAccount.spec.ts:109`. Після правки
      `grep -rn "section=security\|section: 'security'" src e2e ../../documentation --exclude-dir=dist`
      порожній.
- [ ] `account-layout.spec.ts`: повторний клік на поточну секцію — та сама позиція верху
      секції, що й перехід за адресою.
- [ ] `mfa.md` (обидві мови): `/account?section=security` → `/account#security`.

**Перевірка:** `pnpm --filter frontend test`; три mock-проєкти для `account-layout`,
`admin-staff-mfa`, `page-scroll`; `pnpm docs:build && pnpm docs:verify`.

## T7 · Модальні вікна

Файли: `src/components/ui/UiModal.vue`, `src/components/auth/AuthModalShell.vue`,
`src/composables/useModalDialog.ts` (+ його тести), `e2e/mock/modal-scroll-lock.spec.ts`.

- [ ] Unit (червоний): стек `openDialogs` — перше вікно ставить `overflow: hidden` на
      `documentElement`; друге поверх — не змінює; закриття верхнього — блокування лишається;
      закриття останнього — знято; заміна (закрити й одразу відкрити в одному тіку) — не
      мигає.
- [ ] `useModalDialog`: блокування на першому відкритті, зняття на закритті останнього.
- [ ] `UiModal`, `AuthModalShell`: оверлей у `<Teleport to="body">`. Перевірити кожне вікно
      (`UiConfirmDialog`, `AvatarEditorModal`, `AppleInstallDialog`, `RoleChangeDialog`,
      `AdminUserDetailModal`, `KnowledgeBaseArticleForm`, `MfaResetDialog`, вхід / реєстрація):
      scoped-стилі через `:deep` і CSS-змінні теми, що спиралися на предка сторінки.
- [ ] Панелі з власною прокруткою: `overscroll-behavior: contain`.
- [ ] e2e `modal-scroll-lock.spec.ts` (три рушії):
    - сторінка прокручена вниз → відкрити вікно → колесо над оверлеєм → `scrollY` той самий →
      закрити → `scrollY` той самий;
    - вхід → реєстрація (заміна вікна): блокування тримається;
    - `/admin/users`, вікно користувача: колесо над оверлеєм не змінює `scrollTop`
      `.admin-content`.
- [ ] Оновити unit-тести компонентів, що шукають вікно в `wrapper` (після `Teleport` — у
      `document.body` або `attachTo` + `global.stubs.teleport`).

**Перевірка:** `pnpm --filter frontend test`; `modal-scroll-lock.spec.ts` у трьох
mock-проєктах; `notifications.spec.ts` і auth-сценарії mock — зелені.

## T8 · Друк

Файли: `src/styles.css`, `src/views/admin/AdminLayout.vue` або `src/assets/admin.css`,
`e2e/mock/page-scroll.spec.ts` (або окремий `print.spec.ts` у `SCROLL_SPECS`).

- [ ] e2e (червоний), `page.emulateMedia({ media: 'print' })`:
    - `/account`: шапка прихована; жоден предок `.app-main` не має `overflow` ≠ `visible` з
      обмеженою висотою; `#notifications` має ненульовий розмір і лежить у межах
      `document.scrollingElement.scrollHeight`;
    - `/admin/users`: останній рядок таблиці — так само.
- [ ] `styles.css` `@media print`: приховати `.app-header`, `UpdateNotification`,
      `ChunkLoadNotice`, `AiDisclosureBanner`; `.app-main--own-scroll` — `height: auto`,
      `overflow: visible`, `display: block`.
- [ ] Адмінка `@media print`: `.admin-shell`, `.admin-body`, `.admin-content`, картка
      таблиці — `height: auto; overflow: visible`; бічна навігація прихована.

**Перевірка:** друк-сценарії в `mock`; вручну — «Друк» у Chrome для `/account` і
`/admin/users`: остання секція / рядок у PDF.

## T9 · Нові e2e-сценарії

Файли: `src/router/index.ts` (тестовий маршрут), `src/views/e2e/ScrollFixtureView.vue`,
`src/env.d.ts`, `playwright.config.ts` (`webServer` mock), `e2e/mock/query-scroll.spec.ts`,
`e2e/mock/page-scroll.spec.ts`.

- [ ] Тестова сторінка: довгий список (≥ 3 висоти вікна) з `id="results"` посередині,
      `id="filters"` і секцією `id="1abc"` нижче першого екрана; кнопки `push ?page=N`, `replace ?page=N`, `push ?sort=X#results`,
      `push #filters`. Маршрут `/__e2e/scroll` додається лише коли
      `import.meta.env.VITE_E2E_SCROLL_FIXTURE === 'true'`, сторінка — лінивий імпорт.
      Прапорець — у команді `webServer` mock (поруч з `vite build --outDir dist-e2e-mock`) і в
      `ImportMetaEnv` (`src/env.d.ts`).
- [ ] Переконатися, що звичайна збірка не містить сторінки: `pnpm --filter frontend build` і
      `grep -r ScrollFixture dist` порожній; `check-bundle-graph` (ADR 0005) зелений.
- [ ] `query-scroll.spec.ts` (три рушії):
    - `?page=1`, прокрутити до 400 → `push ?page=2` → `scrollY` ≈ 400 → прокрутити до 900 →
      «Назад» → ≈ 400 → «Вперед» → ≈ 900 (±10px);
    - `replace ?page=3` → `scrollY` не змінився;
    - **лише query з незмінним hash:** `page.goto('/__e2e/scroll?sort=name#results')` →
      дочекатися секції `#results` під шапкою → прокрутити повз неї (наприклад, +600) і
      запам'ятати `scrollY` → `push ?sort=date#results` → `page.waitForURL(/\?sort=date#results$/)`
      → `scrollY` той самий (±2px). Початковий URL уже має `#results`, тож тест перевіряє саме
      зміну query, а не зміну якоря;
    - `push #filters` → `#filters` під шапкою;
    - пряме відкриття `/__e2e/scroll#1abc` (`page.goto`) → секція `1abc` у вікні, її верх на
      `--app-header-offset + --space-4` від верху (±2px).
- [ ] Ручна прокрутка до появи даних: «Назад» на `/notifications` з затриманою відповіддю
      API → `wheel` до появи даних → після появи позиція не перескакує.
- [ ] Reload: прокрутити `/account`, `page.reload()` — чи повертається позиція. Записати
      результат; якщо так — залишити сценарій, якщо ні — видалити і записати як обмеження.
- [ ] Смуга прокрутки вікна: `page.mouse.down()` на смузі прокрутки під час очікування — чи
      скасовує в кожному рушії. Результат по рушіях — у `progress.md` і в документацію (T11).

**Перевірка:** `playwright test --list` показує **всі** сім файлів `SCROLL_SPECS` у `mock`,
`mock-firefox` і `mock-webkit` (`modal-scroll-lock.spec.ts` з'являється в T7, тож T9 закривається
після T7); три mock-проєкти зелені.

## T10 · `e2e-visual`

- [ ] `pnpm --filter frontend test:visual` (`playwright.visual.config.ts`) на тій самій машині,
      що знімала еталони в T0.
- [ ] Різниця, що пояснюється зміною (смуга прокрутки через `scrollbar-gutter`, шапка, друк),
      — оновити бази; кожну оновлену базу з причиною — у `progress.md`. Непояснена різниця —
      дефект, виправити.

**Перевірка:** `e2e-visual` зелений.

## T11 · Документація й коментарі

- [ ] `documentation/frontend/index.md` і `documentation/en/frontend/index.md`: замість абзацу
      про `.app-main` — розділ «Прокрутка» / «Scrolling»:
    - сім гарантій шаблону (план, розділ «Гарантії шаблону»);
    - контракт `ownScroll` (таблиця Р3);
    - правила змін URL у порядку пріоритету (таблиця Р5);
    - межі: скасування з глобального `beforeEach`, не з `beforeRouteLeave`; координата, а не
      видимий рядок; Safari без scroll anchoring; `pointerdown` зі смуги прокрутки за
      рушіями (результат T9); reload (результат T9);
    - правила для автора сторінки: `--app-header-offset` для закріплених елементів, без
      `overflow: hidden` на обгортках, пагінація сама робить `window.scrollTo`, модальні
      вікна — через `UiModal` / `useModalDialog`;
    - `scrollBehavior` — тимчасовий адаптер до застарілого API vue-router; перехід на
      `ScrollRestoration` — окрема фіча.
- [ ] `src/env.d.ts` (`ownScroll`): контракт Р3 коротко.
- [ ] Коментарі про `.app-main` як контейнер прокрутки: `styles.css:344`, `UserAccount.vue:45`,
      `NotificationsView.vue:16`, `SupportView.vue:5`, `UiReadingPage.vue:5`,
      `stores/notifications.ts:65`.
- [ ] `src/components/ui/README.md`: `UiModal` рендериться в `body`, блокує прокрутку фону.
- [ ] `docs/plan/ui-polish-plan.md`, Р1: «Замінено feat-350, див. `window-scroll-plan.md`».

**Перевірка:** `pnpm docs:build && pnpm docs:verify`; `grep -rn "app-main" src` — лише
`App.vue` (розмітка й стилі) і тести.

## T12 · Фінальні перевірки й `review`

- [ ] `make check` зелений.
- [ ] `pnpm --filter frontend test:e2e` зелений; у `progress.md` — кількість виконаних і
      пропущених тестів по проєктах (`mock`, `mock-firefox`, `mock-webkit` окремо) і приріст
      часу проти базової лінії T0.
- [ ] `e2e-visual` зелений (T10).
- [ ] `pnpm docs:build && pnpm docs:verify` зелені.
- [ ] `grep -rn "main-scroll\|createMainScroll\|backForwardTracker" src` порожній.
- [ ] Ручна перевірка в браузері (записати в `progress.md`): `/account` — прокрутка, якорі,
      «Назад»; `/notifications` — «Показати ще», «Назад»; `/support`; `/admin/users` з
      модальним вікном; друк `/account` і `/admin/users` до кінця.
- [ ] Фізичний iPhone (Safari): адресний рядок ховається на `/account`; тап по статус-бару —
      нагору; `/support` з екранною клавіатурою — поле вводу у вікні, вікно не прокручується;
      модальне вікно на прокрученій сторінці — фон стоїть, позиція після закриття та сама;
      pull-to-refresh на звичайній сторінці. Модель і версія iOS — у `progress.md`.
- [ ] Evidence of Completion у `progress.md`; коміт і push гілки.
- [ ] PR реалізації в `dev`; координаційний PR `feat-350` → `review`.

## T13 · Після мерджу

- [ ] PR «Mark feat-350 done»: статус `done`, `evidence` — коміт злиття в `dev`, кількості
      тестів по проєктах, результати T9 (reload, смуга прокрутки, anchoring у WebKit), iPhone;
      видалити `feature-state/feat-350/`.
