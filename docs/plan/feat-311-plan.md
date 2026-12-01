# feat-311 · Декомпозиція `MenuButton.vue`

Дата: 2026-12-01. База: `main` `1fad6a0d`. Гілка: `refactor/feat-311-menu-button`.

## 1. Навіщо

`packages/frontend/src/components/MenuButton.vue` має 721 рядок: скрипт 133, шаблон 345, стилі 240. Шаблон роздувають два джерела:

- 15 вбудованих `<svg>` з довгими `path`, разом приблизно 170 рядків;
- три однакові заголовки груп акордеона (іконка, підпис, шеврон, `aria-expanded`/`aria-controls`) і три однакові контейнери `.group-items` з `inert` та анімацією висоти.

Мета: читати й тестувати акордеон окремо від меню й тримати пункти як дані. Зовнішній контракт не змінюється.

### Що з початкового опису задачі не підтвердилося

- **Швидких налаштувань у меню немає.** Палітра, шрифт і мова живуть у `components/account/AccountAppearanceSettings.vue`. У меню є лише одна кнопка перемикання **Режиму** (світлий/темний) у групі Account. Окремий `MenuAppearanceControls.vue` складався б з однієї кнопки, тому його не робимо.
- У глосарії цей перемикач називається **Режим**, а не «тема» (`GLOSSARY.md`, розділ «Вигляд»).
- Груп три (Navigation, Account, Legal), а не дві. Install App і Logout стоять поза групами.

## 2. Рішення

| #   | Рішення                                                                                                                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Чистий рефакторинг. Без видимих змін і без нових функцій.                                                                                                                                                                                                                                   |
| Q2  | Один загальний `MenuGroup.vue` (розділ акордеона) і пункти як дані в `menu-items.ts`. Компонентів `MenuAppearanceControls` і `MenuNavigationGroups` не створюємо.                                                                                                                           |
| Q3  | Вбудовані SVG переносимо як є (заливкові іконки). Перехід на `UiIcon` (контурні) змінив би вигляд, тому він поза обсягом.                                                                                                                                                                   |
| Q4  | Дубль «Support» (є і в Navigation, і в Legal) лишається. У PR згадуємо його як знахідку.                                                                                                                                                                                                    |
| Q5  | Контракт: проп `dashboard`, ті самі класи (`.menu-container`, `.menu-button`, `.dropdown-menu`, `.group-header`, `.group-items`, `.menu-item`, `.logout-item`, `.logout-status`), aria-атрибути, `data-testid`, порядок пунктів і фокусу. Наявні юніт- та e2e-тести проходять **без змін**. |
| Q6  | Окремий запис `feat-311` у реєстрі, звичайний життєвий цикл.                                                                                                                                                                                                                                |
| Q7  | Розкладка: `components/menu/MenuGroup.vue`, `components/menu/menu-items.ts`, `components/menu/__tests__/MenuGroup.spec.ts`. `MenuButton.vue` лишається на своєму шляху: на нього посилаються `AppHeader.vue`, тести й `src/__tests__/navigation-whitelist.spec.ts`.                         |
| Q8  | `openGroup` (правило «відкрита одна група») лишається в `MenuButton`. `MenuGroup` повністю керований ззовні: пропи `open`, `label`, `icon`, подія `toggle`. `useId()` для `aria-controls` він генерує сам, тому об'єкт `groupIds` з `MenuButton` зникає.                                    |
| Q9  | Стилі: вміст слота належить scoped-області батька, тож `.menu-item` і його стани лишаються в `MenuButton`. `MenuGroup` забирає `.group-header`, `.group-header-left`, `.chevron`, `.group-items`, `.group-items-inner`. Без `:deep` і без спільного CSS-файлу.                              |
| Q10 | Пункт Dashboard лишається явним рядком у шаблоні перед `v-for` пунктів Navigation, бо він умовний, бере іконку з `UiIcon` і має `aria-current`. Legal повністю будується з даних. Група Account — явна розмітка всередині `<MenuGroup>` (перехід на `/account` і дія Режиму).               |

## 3. Задачі

### T1 · `components/menu/MenuGroup.vue`

- [x] Пропи: `open: boolean`, `label: string`, `icon: string` (`d` іконки 18×18, `fill="currentColor"`; усі іконки меню мають один `path`). Подія: `toggle`.
- [x] Розмітка 1:1 з нинішньою: `button.group-header[type=button]` з `@click.stop`, `:aria-expanded="open"`, `:aria-controls`. Усередині `.group-header-left` з іконкою й `<span>`, потім `svg.chevron` з `:class="{ open }"`. Нижче `div.group-items` з `:id`, `:class="{ expanded: open }"`, `:inert="!open"`, а в ньому `div.group-items-inner` зі слотом за замовчуванням.
- [x] `const id = useId()` для пари `aria-controls` ↔ `id`.
- [x] Стилі груп переносяться з `MenuButton.vue` без змін.
- [x] `components/menu/__tests__/MenuGroup.spec.ts` перевіряє:
    - `aria-expanded` і `inert` при `open` true/false;
    - `aria-controls` вказує на `id` контейнера;
    - клік по заголовку викидає `toggle` і не спливає до батька (`stopPropagation`);
    - слот рендериться;
    - шеврон має клас `open`.

### T2 · `components/menu/menu-items.ts`

- [x] Тип `MenuLink = { readonly labelKey: string; readonly path: string; readonly icon: string }`. `labelKey` — ключ i18n (`menu.support` тощо).
- [x] `NAVIGATION_ITEMS`: Support, About. `LEGAL_ITEMS`: Support, AI Policy, Privacy Policy, Terms, Cookies. Порядок як зараз.
- [x] `GROUP_ICONS`: `navigation`, `account`, `legal` (шляхи 18×18 із заголовків груп).
- [x] Іконки для групи Account (My account, Режим світлий/темний) і Logout теж кладемо сюди константами, щоб у шаблоні не лишилося довгих `path`.
- [x] Усі шляхи SVG копіюємо байт-у-байт із нинішнього `MenuButton.vue`.

### T3 · `MenuButton.vue` на нових частинах

- [x] Три групи стають `<MenuGroup :open="openGroup === '…'" :label="t('…')" :icon="GROUP_ICONS.…" @toggle="toggleGroup('…')">`.
- [x] Navigation: явний Dashboard (`v-if="props.dashboard"`, `UiIcon`, `aria-current`), потім `v-for` по `NAVIGATION_ITEMS`. Legal: `v-for` по `LEGAL_ITEMS`. Ключ — `path`; для Support у двох різних групах це не конфліктує.
- [x] Іконки пунктів рендеряться однаково: `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path :d /></svg>`. Окремий компонент для цього не потрібен, якщо розмітка займає 3–4 рядки.
- [x] Лишаються без змін: тригер, дровер, `toggleMenu` / `closeMenu`, фокус на першу кнопку, Escape, клік поза `.menu-container`, Install і `AppleInstallDialog`, Logout і `logoutKept`.
- [x] Видаляємо `groupIds` і стилі груп. Стилі `.menu-item` лишаються.
- [x] Очікуваний розмір: 350–400 рядків. Вийшло 460: 225 рядків — стилі пунктів і дровера, які лишаються в `MenuButton` (Q9).

### T4 · Перевірки

- [x] Без змін проходять:
    - `components/__tests__/MenuButton.spec.ts`
    - `components/__tests__/AppHeader.spec.ts`
    - `src/__tests__/navigation-whitelist.spec.ts`
- [x] `make check`.
- [x] `pnpm --filter frontend test:e2e`, зокрема:
    - `e2e/mock/header-keyboard.spec.ts`
    - `e2e/mock/app-header.spec.ts`
    - `e2e/mock/logout-kept.spec.ts`
    - `e2e/mock/install-app-*.spec.ts`
    - `e2e/mock/dashboard.spec.ts`
    - `e2e/mock/admin-roles.spec.ts`
- [x] Перевірка в світлому й темному Режимі на телефоні й десктопі (замість ручної: тимчасовий Playwright-спек знімав відкрите меню до й після, 20 знімків, попіксельно однакові; клавіатура, Logout і Install покриті наявними e2e):
    - відкрити меню, перемикати групи (відкрита лише одна, анімація висоти);
    - Tab / Shift+Tab / Escape (фокус повертається на гамбургер);
    - пункт Режиму;
    - Logout.
- [x] Доказ, що розмітка не змінилася: порівняти `innerHTML` відкритого `.dropdown-menu` до й після рефакторингу. Ігноруємо лише атрибути `data-v-*` та значення `useId` (`id` / `aria-controls`). Результат записати в `progress.md`.

## 4. Поза обсягом

- Прибрати дубль «Support» (зміна поведінки).
- Перевести іконки меню на `UiIcon` (зміна вигляду).
- Швидкі налаштування (палітра, шрифт, мова) в меню. Це нова фіча, для неї потрібен окремий `feat-XXX`.

## 5. Ризики

- **Scoped-стилі.** `MenuGroup` отримує власний `data-v-*`. Пункти в слоті лишаються в області `MenuButton`, тому `.menu-item` стилізується як раніше. Порівняння розмітки й ручна перевірка T4 це підтверджують.
- **`@click.stop` на заголовку групи** має лишитися: без нього клік по заголовку дійшов би до обробника на `window`. Зараз це не закриває меню (`closest('.menu-container')`), але поведінку тримаємо 1:1. Покрито юніт-тестом T1.
- **Фокус при відкритті меню** шукає `button:not([disabled])` у дроверi. Першою кнопкою, як і раніше, буде Install App або заголовок Navigation.
