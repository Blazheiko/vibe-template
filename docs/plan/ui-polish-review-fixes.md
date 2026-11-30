# Доопрацювання UI — виправлення за рев'ю реалізації (feat-306)

**Статус:** до виконання (2026-11-30). Рев'ю реалізації feat-293…feat-305 (зріз
`6dc7e1de..8731c272`) відносно [`ui-polish-plan.md`](./ui-polish-plan.md) і
[`ui-polish-spec.md`](./ui-polish-spec.md). Усе нижче виправляється в одній фічі `feat-306`.
Номери рядків — на момент рев'ю, шукати за змістом.

## Major

### 1. Курсор `next` у сторі сповіщень застрягає після `mergeHead` (feat-293, Р1)

- Де: `packages/frontend/src/stores/notifications.ts:50-67`, `:126-132`.
- Проблема: коли `mergeHead` повертає не-null, `readPage` оновлює `items.value`, але не
  `next.value`. Якщо на вкладці «Лише непрочитані» користувач прочитав кілька верхніх сповіщень
  (або частину видалено), нова перша порція зміщується нижче попереднього курсора
  (`BigInt(data.next) < BigInt(next.value)`), tail порожній, а `next.value` лишається на старому
  більшому id. «Показати ще» запитує вже завантажені id, дедуплікація їх відкидає, список не росте.
- Виправлення: у гілці `merged !== null` оновлювати курсор, якщо перша порція зайшла глибше
  (`if (next.value !== null && data.next !== null && BigInt(next.value) > BigInt(data.next)) next.value = data.next`);
  unit-тест у `stores/__tests__/notifications.spec.ts`.

### 2. `backForwardTracker` губить відновлення прокрутки, коли popstate скасовує попередню навігацію (feat-293, Р1)

- Де: `packages/frontend/src/router/index.ts:198-200`, `src/utils/main-scroll.ts:85-98`.
- Проблема: `router.afterEach` викликає `isBackOrForward(to)` до перевірки
  `if (failure !== undefined) return`. Коли навігація N1 ще триває, а користувач тисне Back (N2):
  `history.listen` ставить `popped = N2`, Vue Router скасовує N1 і викликає
  `afterEach(N1, from, CANCELLED)`; `isBackOrForward(N1)` бачить невідповідність і скидає
  `popped = null`. Коли завершується N2, restore = false, `.app-main` стрибає на 0.
- Виправлення: не чіпати `popped` при `isNavigationFailure(failure, NavigationFailureType.cancelled)`;
  тест у `utils/__tests__/main-scroll.spec.ts`.

### 3. Статус WebSocket у шапці хибно блимає «Offline» / «Reconnecting…» після повторного входу (feat-295, Р10)

- Де: `src/components/AppHeader.vue:50-55`, `src/composables/useWebSocketConnection.ts:240-244`.
- Проблема: `AppHeader` передає `socketGeneration.value > 0` як `everOpened`. `socketGeneration` —
  глобальний монотонний лічильник (на нього покладається `useAdminChannel`), не скидається при
  `websocketClose()`. Після «увійшов → вийшов → увійшов» без перезавантаження шапка під час
  початкового підключення показує «Offline»/«Reconnecting…».
- Виправлення: окремий `hasOpenedInSession = ref(false)`: `true` в `onConnected()`, `false` у
  публічному `websocketClose()` (зберігши внутрішній stop для кодів 4000–4099, щоб під час
  активної сесії «Offline» лишався видимим).

### 4. `resolveBackTarget` і `App.vue` не нормалізують шлях (feat-295/296, Р6/Р13)

- Де: `src/utils/navigation-target.ts:60-66`, `:77-88`, `src/App.vue:173`, `:187`,
  `src/components/MenuButton.vue:21`.
- Проблема: Vue Router матчить маршрути без урахування регістру й кінцевого `/`, у репозиторії є
  `normalizeRoutePath` (`src/utils/route-path.ts`), але:
    - `resolveBackTarget` перевіряє `SIGN_IN_PAGES.includes(pathOf(previous))` без нормалізації →
      `history.state.back` = `/login/`, `/Login`, `/register/` повертає авторизованого на форму
      входу (US 29);
    - `App.vue:187` порівнює сирий `routePath === '/login'` → із чинною сесією на `/login/` чи
      `/Login` користувач лишається на екрані входу (US 36);
    - `recoveryGuardTarget` обрізає `/`, але не регістр (`/Account`);
    - `MenuButton.vue:21` порівнює `route.path === SIGNED_IN_HOME` замість `route.name === 'Dashboard'`.
- Виправлення: `normalizeRoutePath` у `navigation-target.ts` і `App.vue`; `route.name` у `MenuButton.vue`.

### 5. Застарілі глобальні `.modal`, `.modal-overlay.show`, `.form-group input` у `styles.css` ламають `AuthModalShell` і форми (feat-297/299)

- Де: `src/styles.css:462-565`, `src/components/auth/AuthModalShell.vue:88-114`,
  `RegisterEmailForm.vue:175-177`, `RegisterPhoneFlow.vue:312-314`.
- Проблема:
    1. scoped `.modal` в `AuthModalShell.vue` не скидає padding, глобальний `.modal { padding: 30px }`
       додається поверх відступів `.modal-header` / `.modal-content`;
    2. глобальний `.modal-overlay.show` має `animation: modalFadeIn 0.3s`, що конфліктує з
       `--duration-base`, стрибає `blur(5px)` → `blur(8px)` і ігнорує `prefers-reduced-motion`;
    3. глобальний `.form-group input` б'є по чекбоксу `.form-group.terms-agreement` в обох формах
       реєстрації.
- Виправлення: видалити мертві глобальні блоки `.modal-overlay`, `.modal`, `@keyframes modalFadeIn`,
  `.form-group`, `.auth-button` зі `styles.css` (плюс `.modal` ~рядок 322 і `.auth-button:active`
  ~636–639).

### 6. Нестилізовані кнопки, сирі `<input>` і відсутній `.form-message` у підкомпонентах `/account` (feat-297/298)

- Де: `src/components/account/PasskeyList.vue:182-267`, `ReauthDialog.vue:124-164`,
  `SignInSecurity.vue:294-401`, `NotificationPreferences.vue:90-104`.
- Проблема: `PasskeyList.vue` (5 кнопок) і `ReauthDialog.vue` (2) використовують неіснуючі класи
  `.secondary-button`, `.danger-button`, `.primary-button`; поля — сирі `<input>`.
  `SignInSecurity.vue`, `PasskeyList.vue`, `NotificationPreferences.vue` використовують
  `form-message` / `status-warning`, але не підключають `account-sections.css`.
- Виправлення: кнопки → `UiButton`, поля → `UiInput`, підключити стилі `.form-message`.

### 7. `--accent-text` на `--accent-light` не проходить 4.5:1 (feat-305, Р15)

- Де: `src/styles.css:193-314`, `src/assets/auth-forms.css:165-168`, `UiButton.vue:97-99`,
  `views/admin/AdminLayout.vue:188-191`, `MenuButton.vue:667-670`.
- Проблема: `contrast.spec.ts` перевіряє `--accent-text` лише на суцільних `--surface-0/1`, а
  hover і активний пункт меню (`[aria-current='page']`) кладуть напівпрозорий `--accent-light`
  (0.15 у темному, 0.10 у світлому). Alpha-composited контраст: темний режим на `--surface-1` —
  lavender 3.82, monochrome 4.12, rose 4.21, ocean 4.35, mint 4.38, sunset 4.42 (0/6; lavender і на
  `--surface-0` 4.28); світлий на `--surface-0` — sunset 4.08, ocean 4.26.
- Виправлення: у `.dark-theme` `--accent-text: var(--accent-hover)` (або менша прозорість темного
  `--accent-light`); для світлих ocean/sunset трохи затемнити `--accent-hover` або `--surface-2` для
  ghost-hover; alpha-compositing перевірка в `contrast.spec.ts`. Похідні файли/PNG — через
  `make pwa-images`, якщо змінюється `--accent-color`/`--accent-hover` ocean.

### 8. Білий текст на акцентних кнопках у 8 компонентах (feat-305, Р15)

- Де: адмінка — `components/admin/AdminFilterBar.vue:131-140`, `AuditLogFilters.vue:141-145`,
  `KnowledgeBaseArticleForm.vue:212-216` (і старий fallback `#a05a72`), `RoleChangeDialog.vue:186-190`,
  `MfaResetDialog.vue:182-186`; банери — `ChunkLoadNotice.vue:62-70`, `UpdateNotification.vue:69-77`,
  `AiDisclosureBanner.vue:96-107`.
- Проблема: у темному режимі білий на `--accent-color` — 2.90–3.40:1.
- Виправлення: `color: var(--on-accent)` (або `UiButton`); статична перевірка в `contrast.spec.ts`.

### 9. `--danger-color` у темному режимі (2.70:1) і `--accent-color` як текст у світлому (feat-305, Р15)

- Де: `--danger-color` — `ui/UiField.vue:51-53`, `account/ReauthDialog.vue:198-201`,
  `MenuButton.vue:645-658` (`.logout-status`, `.logout-item`); `--primary-color`/`--accent-color`
  на тексті у світлому (4.09–4.22:1, з `opacity: 0.8` у `AiDisclosureBanner` — 3.21:1) — глобальний
  `a` у `styles.css:373-376`, `AiDisclosureBanner.vue:83-94`, `MenuButton.vue:639-643`,
  `notifications/NotificationBell.vue:174-199`.
- Виправлення: помилки/вихід → `var(--danger-text)`, посилання й акцентний текст →
  `var(--accent-text)`, прибрати `opacity: 0.8` на hover у `AiDisclosureBanner`; розширити
  статичну перевірку `contrast.spec.ts` на `color: var(--danger-color)` і не-hover
  `color: var(--accent-color)`.

## Minor

### Поведінка, UI, доступність

- **Прокрутка** (`utils/main-scroll.ts:40-50`, `:111-132`): якщо сторінка стала коротшою,
  `restore()` крутить `setTimeout` кожні 50 ms усі 3 s; `listenUserScroll` не слухає `pointerdown`
  на скролбарі (`event.target === box`) — перетягування повзунка відкидається назад.
- **Сесія відновлення в шапці** (`utils/header-model.ts:52-61`, `AppHeader.vue:20-21`): на
  `/account` «Назад» і логотип ведуть на `/dashboard`, guard повертає на `/account` (no-op, US 25).
- **Брейкпойнт 768px**: `styles.css:166`, `MenuButton.vue:714` — `max-width: 768px`; `AppHeader.vue:310`,
  `DashboardView.vue:202` — `767.98px` / `min-width: 768px`. `NotificationBell.vue:118-119` на
  мобільному 36×36 замість 44×44.
- **Активний пункт меню адмінки** (`AdminLayout.vue:188-197`): `:hover` перекриває `--active`;
  бракує `:focus-visible` з `--focus-ring`.
- **SupportView** (`SupportView.vue:174-202`, `styles.css:570-578`): поле вводу активне під час
  скелетона — повідомлення перезатирається відповіддю `getChatHistory()`; застарілий глобальний
  `.typing-indicator` додає `border-top`.
- **`mfa-reset-notice`** (`AdminUsersView.vue:264-271`): усередині прокручуваної `.table-wrap` після
  `</table>` — поза видимою областю.
- **`UiSelect` не успадковує Inter** (`styles.css:394-398`): `font-family: inherit` без `select`.
- **`.status-warning`** (`styles.css:91`, `ActiveSessions.vue:249-251`): `--warning-color: #b06a10` —
  4.27:1 (світлий), 3.75:1 (темний) як текст.
- **`.form-message`** (`account/account-sections.css:4-8`): `margin: 0` притискає повідомлення до
  кнопки в секціях без `.profile-form` (`AccountPasswordSection`, `AccountPushSettings`,
  `AccountContactLinking`, `AccountSignInMethods`).
- **`prefers-reduced-motion`** (`styles.css:624-634`, `views/Login.vue:126-145`): не вимикає
  `button:active { transform: scale(0.97) }` і тайпрайтер/миготіння курсора на `/login`.
- **Доступність форм і `DashboardSecurityCard`**: у `LoginForm`, `ForgotPasswordFlow`,
  `RegisterEmailForm`, `RegisterPhoneFlow` поля `UiInput` не прив'язані `aria-describedby` до
  `.error-message`, `.form-error` без `role="alert"`; у `DashboardSecurityCard.vue:32-83` дві
  `role="status"` читають однаковий текст завантаження двічі, лоадери не перевіряють
  `error !== null` явно.

### Збірка, тести, документація

- `vite.config.ts:47`: `BUILD_TIMESTAMP` ще число (`JSON.stringify(Date.now())`), хоча `env.d.ts:60`
  і `vite.sw.config.ts:36` вже рядок.
- `src/__tests__/contrast.spec.ts:118-142`: парсер `:hover` перевіряє `selector.includes(':hover')`
  і `!part.includes('.dark-theme')` незалежно (пропустить `:not(.dark-theme) .x:hover`, хибно
  спрацює на `.a, .dark-theme .b:hover`).
- `src/__tests__/pwa-images.spec.ts:39-48`: не перевіряє `icons/badge-72.png` і не звіряє список з
  `PWA_IMAGES` у `scripts/generate-pwa-images.mjs`.
- `vite.product.ts:176-179`: dev-кеш палітри скидається лише на `change`, не на `unlink`.
- `vite.palette.ts:115-124`: не кидає помилку, якщо `.dark-theme[data-theme='…']` не знайдено.
- `e2e-csp/csp.spec.ts:64-72`: офлайн-тест шрифту пропускає latin-ext.
- `documentation/.vitepress/theme/custom.css:10-22`: старий ocean `#4e7fa8` замість `#4a79a0`.
- Документація (uk і en):
    - `reference/roles-capabilities.md:49-55`: `/account` для `adminRedirect` замість `/dashboard`;
    - `reference/make.md:114-126`: немає цілі `pwa-images`;
    - `reference/scripts.md:91`: про заблоковані зовнішні шрифти в `test:visual`, немає
      `generate:pwa-images`;
    - `backend/caching-etag.md:65`: не згадує `/theme-boot.js` у `PRECACHE_FILES`, стверджує, що всі
      файли precache у `public/`;
    - `guide/getting-started.md:279`: «тема»/«theme» замість «режим і палітра»/«mode and palette»
      (і «My Account» в uk).

## Suggestions

- `scripts/cold-start-budget.mjs:112-127`: `AppHeader.vue`, `MenuButton.vue`, `NotificationBell.vue`
  у `FORBIDDEN_IN_COLD_START`.
- `e2e/mock/first-frame.spec.ts:13-38`: перевіряти й `fontSize` у першому кадрі.
- `ui/UiButton.vue:85-89` — `:hover` для `.ui-button--danger`; `ui/UiCard.vue:18-26` — умови слотів
  `#icon`/`#aside`; `ui/UiPageHeader.vue:46` — `font-weight: 700` → `var(--font-weight-semibold)`;
  прибрати дубль `.visually-hidden` з `ActiveSessions.vue:314`.
- `scripts/generate-pwa-images.mjs:143`: `pathToFileURL(process.argv[1]).href` замість
  `file://${process.argv[1]}`.

## Перевірки (Definition of Done)

`make check` (з `check-cold-start`), `pnpm --filter frontend test:e2e`, `test:e2e:csp`,
`pnpm docs:build && pnpm docs:verify`, `test:visual` до й після, CI `quality`, `e2e`,
`e2e-live`, `test-pg`, `test-redis` зелені.
