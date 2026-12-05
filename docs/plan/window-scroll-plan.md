# Прокрутка сторінки у вікні замість `.app-main` (feat-350)

**Статус:** до виконання (2026-12-05). Замінює рішення Р1 із [`ui-polish-plan.md`](./ui-polish-plan.md)
(feat-293) щодо того, хто прокручує вміст. Номери рядків — на момент написання, шукати за змістом.

## Проблема

feat-293 (Р1) зробив `.app-main` єдиним контейнером прокрутки, а `html`, `body`, `#app` і
`.app-container` отримали `overflow: hidden; height: 100dvh` (`packages/frontend/src/styles.css:345-350`,
`src/App.vue:237-262`). Через це застосунок сам відтворює те, що браузер і роутер дають для вікна:

- позиція для «Назад» / «Вперед», перехід на `#fragment`, очікування асинхронного вмісту, зупинка
  відновлення, щойно користувач прокручує сам (колесо, дотик, клавіші, натискання на смугу
  прокрутки за координатами): `src/utils/main-scroll.ts` (201 рядок), обв'язка в
  `src/router/index.ts:174-215` (~45 рядків), тести `src/utils/__tests__/main-scroll.spec.ts`
  (537 рядків);
- шість комітів виправлень крайових випадків (feat-293 → feat-306): скасована навігація,
  редирект у guard, перетягування смуги прокрутки, сторінка, що стала коротшою.

Наслідки для застосунків, що виростуть із шаблону:

1. **Бібліотеки, що слухають `window`, не працюють без налаштування:** `useWindowScroll`,
   `useInfiniteScroll` без `target`, page-mode віртуальних списків, кнопки «нагору», аналітика
   глибини прокрутки. Помилки при цьому немає: бібліотека просто нічого не робить.
2. **Друк обрізається до першого екрана:** `overflow: hidden` + `100dvh` на `html`/`body`, а
   `@media print` у застосунку немає. Довга таблиця чи звіт не друкуються.
3. **Мобільний Safari:** адресний рядок не ховається при прокрутці, тап по статус-бару не
   повертає нагору; `overscroll-behavior: none` вимикає pull-to-refresh.
4. **Кожна нова схема прокрутки — ще один особливий випадок** поряд з `meta.ownScroll`.

`position: sticky` усередині `.app-main` працює (прив'язується до найближчого контейнера
прокрутки), тому сам по собі він не аргумент.

## Рішення

### Р1. Прокручує вікно

- `html`, `body`: прибрати `height: 100dvh`, `overflow: hidden`, `overscroll-behavior: none`.
- `#app`: `min-height: 100dvh` замість `height: 100dvh`, без `overflow: hidden`.
- `.app-container`: без `overflow: hidden`. Якщо потрібен захист від горизонтального
  переповнення — `overflow-x: clip`, не `hidden` (`hidden` створює контейнер прокрутки й ламає
  `sticky` шапки).
- `.app-main`: звичайна обгортка (`flex: 1`), без `overflow-y: auto`,
  `overscroll-behavior` і `-webkit-overflow-scrolling`. `data-testid="app-main"` лишається як
  межа вмісту.
- `scrollbar-gutter: stable` на `html`: сторінка без прокрутки і сторінка з нею не зсуваються
  по горизонталі при переході.

### Р2. Шапка — `position: sticky`

`.app-header` (`src/components/AppHeader.vue:136`): `position: sticky; top: 0` замість
`position: relative`; `z-index: 300` і напівпрозорий фон з `backdrop-filter` лишаються (тепер
вміст справді проходить під ним). Висота — як і раніше токен `--header-height`
(перевіряє `e2e/mock/app-header.spec.ts`).

### Р3. Сторінки з власною прокруткою (`meta.ownScroll`)

`/support` і `/admin/*` лишаються з власним контейнером прокрутки, але висоту беруть від вікна:

- `.app-container` отримує змінну `--app-header-offset`: `var(--header-height)`, коли шапку
  показано, `0` — коли ні (`hideHeader`).
- `.app-main--own-scroll`: `height: calc(100dvh - var(--app-header-offset)); overflow: hidden;
display: flex; flex-direction: column`. Вміст не вищий за вікно, тож вікно на цих сторінках
  не прокручується.
- `SupportView` (`height: 100%`) і `.admin-shell` (`flex: 1; min-height: 0`) не змінюються.
- `meta.ownScroll` і його опис у `src/env.d.ts` лишаються (змінюється лише коментар).

Позицію внутрішніх контейнерів (`.admin-content`, стрічка чату) при «Назад» ніхто не
відновлює — як і зараз; це поза обсягом.

### Р4. Позиція: `scrollBehavior` роутера

Власний механізм із `main-scroll.ts` замінює `scrollBehavior` у `createRouter`
(новий модуль `src/router/scroll-behavior.ts`, ~60 рядків):

- **«Назад» / «Вперед»** (`savedPosition !== null`): чекати, доки документ стане достатньо
  високим (`document.documentElement.scrollHeight - innerHeight >= savedPosition.top`; спостерігач
  `ResizeObserver` на `#app` + `MutationObserver`, як `watchContentOf` зараз), не довше
  3000 мс; повернути `savedPosition` (або максимально можливу позицію після тайм-ауту).
- **Фрагмент** (`to.hash`): дочекатися елемента (логіка `scroll-to-hash.ts`, до 3000 мс) і
  повернути `{ el: to.hash, top: <відступ шапки> }`; без елемента — `{ top: 0 }`.
- **Інакше** — `{ top: 0 }`.
- **Скасування:** очікування припиняється, коли (а) почалася новіша навігація (лічильник
  поколінь у модулі, `scrollBehavior` тоді повертає `false`), або (б) користувач прокрутив сам:
  будь-яка подія `scroll` вікна під час очікування. Поки чекаємо, застосунок вікно не
  прокручує, тож кожна `scroll` — від користувача (колесо, дотик, клавіші, смуга прокрутки).
  Евристика координат смуги прокрутки й `listenUserScroll` більше не потрібні.
- **Перезавантаження сторінки:** перевірити, чи vue-router 5.4 відновлює позицію після reload
  (він зберігає `scroll` у `history.state`). Якщо так — зафіксувати e2e-тестом; якщо ні — не
  вимога цієї фічі.

**Застереження.** У vue-router 5.4 `scrollBehavior` позначено `@deprecated` на користь
`ScrollRestoration` / `useScrollRestoration()` з `vue-router/experimental`
(`node_modules/vue-router/dist/index-u4XkZVDG.d.ts:1303`). Обираємо `scrollBehavior`: це
стабільний код, що працює з вікном, а експериментальний API у шаблоні може змінитися в
мінорному релізі. Перехід на `ScrollRestoration` — окрема фіча, коли він стане стабільним
(тоді ж отримаємо збереження в `sessionStorage` і позиції внутрішніх контейнерів).

### Р5. Якорі й `sticky` під шапкою

- `.app-main [id] { scroll-margin-top: var(--space-4) }` (`App.vue`) →
  `scroll-margin-top: calc(var(--header-height) + var(--space-4))`: секція `/account#sessions`
  не ховається під шапкою.
- `.account-nav` (`src/views/UserAccount.vue:132`): `top: var(--space-4)` →
  `top: calc(var(--header-height) + var(--space-4))`.
- Пошук інших `position: sticky` поза контейнерами з власною прокруткою; `admin.css:42`
  (`thead` у картці з власною прокруткою) не змінюється.

### Р6. Модальні вікна блокують прокрутку сторінки

Зараз фон під модальним вікном прокручує `.app-main`, після зміни — вікно. `useModalDialog`
(`src/composables/useModalDialog.ts`, вже веде стек `openDialogs`) ставить
`overflow: hidden` на `document.documentElement`, коли відкрито перше вікно, і знімає, коли
закрито останнє. `scrollbar-gutter: stable` (Р1) не дає вмісту зсунутися. Панелям
`UiModal` / `AuthModalShell` з власною прокруткою — `overscroll-behavior: contain`.
Меню (`MenuButton`) і дропдаун дзвоника — не модальні, не змінюються.

### Р7. Друк

`@media print` у `styles.css`: шапка, банери (`UpdateNotification`, `ChunkLoadNotice`,
`AiDisclosureBanner`) і плаваючі елементи приховані; `.app-main--own-scroll` — `height: auto;
overflow: visible`. Вимога: довга сторінка друкується повністю.

### Р8. Pull-to-refresh і `overscroll-behavior`

Повертається нативна поведінка вікна (pull-to-refresh на мобільних). Сторінки з власною
прокруткою не прокручують вікно, тож там нічого не змінюється.

## Що видаляється

- `src/utils/main-scroll.ts` і `src/utils/__tests__/main-scroll.spec.ts`.
- Обв'язка в `src/router/index.ts`: `createMainScroll`, `backForwardTracker`, `listenUserScroll`,
  `beforeEach`/`afterEach` для прокрутки.
- `scroll-to-hash.ts` лишається (його використовує `UserAccount.vue` для повторного переходу на
  поточний фрагмент і `scroll-behavior.ts` для очікування елемента).

Очікуваний баланс: −~780 рядків (код + тести), +~60 рядків модуля і ~150 рядків його тестів.

## Тести

### Unit (`src/router/__tests__/scroll-behavior.spec.ts`)

- нова сторінка → `{ top: 0 }`; фрагмент → `{ el, top }` після появи елемента; фрагмент без
  елемента після тайм-ауту → `{ top: 0 }`;
- «Назад» із достатньою висотою → одразу `savedPosition`; з недостатньою → після зростання
  вмісту; після тайм-ауту → наявний максимум;
- новіша навігація під час очікування → `false`; подія `scroll` під час очікування → `false`.

### e2e (`packages/frontend/e2e/mock`)

Хелпер `main(page)` (`page-scroll.spec.ts`, `app-header.spec.ts`, `account-layout.spec.ts`,
`notifications.spec.ts:172`) замінюється читанням `window.scrollY` / `page.mouse.wheel`. Сценарії
зберігають зміст:

- `/account` прокручується до останньої секції (усі розміри й шрифт 20px), шапка лишається
  вгорі вікна (`boundingBox().y === 0` після прокрутки);
- `/account#sessions` відкривається на секції, її верх не під шапкою;
- `/support`: поле вводу у вікні, прокручується лише чат, `window.scrollY === 0`;
- `/admin/users`: заголовки колонок лишаються на екрані (`admin-tables.spec.ts`), вікно не
  прокручується;
- `/terms`: коротка сторінка не прокручується;
- `/`, `/login` при 375×667 і шрифті 20px: кнопки входу досяжні;
- сповіщення: «Показати ще» досяжне, «Назад» відновлює позицію в межах першої порції й нижче
  (усі чотири сценарії `page-scroll.spec.ts:227-378`);
- нове: відкрите модальне вікно — колесо над фоном не прокручує сторінку;
- нове: друк — `page.pdf()` (Chromium) довгої сторінки `/account` має більше однієї сторінки.

`e2e-visual`: перегенерувати базові знімки, лише якщо різниця пояснюється зміною (смуга
прокрутки, шапка); кожну оновлену базу перелічити в `progress.md`.

## Документація

- `documentation/frontend/index.md` і `documentation/en/frontend/index.md`: абзац про прокрутку
  (зараз «Сторінка прокручується в `.app-main` під шапкою… [`main-scroll.ts`]…») — вікно,
  `sticky`-шапка, `ownScroll` бере висоту вікна мінус шапку, позицію відновлює `scrollBehavior`
  роутера.
- Коментарі, що посилаються на `.app-main` як контейнер прокрутки: `styles.css:344`,
  `src/env.d.ts:17-19`, `UserAccount.vue:45`, `NotificationsView.vue:16`, `SupportView.vue:5`,
  `UiReadingPage.vue:5` (`min-height: 100%` → перевірити, що коротка сторінка займає висоту
  вікна під шапкою), `stores/notifications.ts:65` (scroll anchoring — тепер вікна).
- `ui-polish-plan.md`, Р1: примітка «замінено feat-350, див. `window-scroll-plan.md`».

## Ризики

- **`sticky` ламається, якщо будь-який предок шапки має `overflow` ≠ `visible`.** Тому Р1
  прибирає `overflow: hidden` з `#app` і `.app-container`; e2e на шапку після прокрутки це
  ловить.
- **`100dvh` на `ownScroll`-сторінках у мобільному Safari** при появі/зникненні адресного рядка:
  вікно на цих сторінках не прокручується, тож рядок не ховається і `dvh` стабільний.
  Перевірити у WebKit-проєкті Playwright.
- **Scroll anchoring сповіщень (feat-310)** тепер працює для вікна; сценарії «Назад нижче першої
  порції» перевіряють, що позиція не стрибає.
- **Сторінки, що порівнюють `scrollTop` `.app-main`** у власному коді — пошук за `app-main` і
  `scrollTop` перед закриттям фічі має бути порожнім (крім стрічки чату й адмінки).

## Критерії готовності

- `make check` зелений.
- `pnpm --filter frontend test:e2e` (chromium, firefox, webkit) зелений; усі сценарії розділу
  «Тести» є й проходять.
- `e2e-visual`: зелений або оновлені бази з поясненням.
- `pnpm docs:build && pnpm docs:verify` зелені.
- Ручна перевірка в браузері: `/account` (прокрутка, якорі, «Назад»), `/notifications` («Показати
  ще», «Назад»), `/support`, `/admin/users`, модальне вікно, друк `/account`; на телефоні
  (або емуляції iOS) — шапка `sticky`, адресний рядок ховається.
- `grep -rn "main-scroll\|createMainScroll\|listenUserScroll" packages/frontend/src` порожній.
