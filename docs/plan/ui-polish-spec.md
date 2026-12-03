# Доопрацювання UI фронтенду — специфікація

**Статус:** готово до реалізації (2026-11-30). Рішення й деталі реалізації — у плані
[`ui-polish-plan.md`](./ui-polish-plan.md) (редакція 9, погоджено власником). Терміни — за
[`GLOSSARY.md`](../../GLOSSARY.md). Фічі — `feat-293`…`feat-305` (записи в
`feature_list.json` додаються окремим PR до `main`).

## Problem Statement

Користувач, що увійшов, не бачить і не може використати частину застосунку:

- Сторінка акаунта не прокручується: секції під першим екраном (безпека входу, сесії, вигляд)
  недоступні.
- Після входу застосунок показує палітру rose, а лендінг і сам застосунок до старту JS — ocean.
  Палітра «стрибає» між кадрами, і різні частини продукту мають різний колір за замовчуванням.
- У модалці входу кнопки «Увійти» й «Продовжити з passkey» злипаються, а вторинна кнопка
  сіра й випадає з палітри.
- Шапка має різну висоту й будову на різних сторінках: адмінка має власну, службові сторінки —
  жодної. Кнопка «Назад» вилазить за межі шапки, а коли історії немає, веде на сторінку входу
  або за межі застосунку.
- Немає сторінки-огляду: після входу користувач одразу опиняється на сторінці акаунта, а в
  меню той самий пункт повторюється двічі.
- Інтерфейс виглядає непреміально: локальні стилі, різні радіуси, поля з відтінком палітри,
  змішані іконки. Акцентний текст і текст на кнопках у кількох палітрах не проходять WCAG AA.
- Інтерфейс називає «темою» і режим (світлий / темний), і палітру.

## Solution

- Вміст кожної сторінки прокручується, а шапка лишається на місці. Лише підтримка й адмінка
  мають власну прокрутку, бо там закріплене поле вводу або бічна панель. «Назад» і «Вперед»
  повертають попередню позицію.
- Палітра за замовчуванням — ocean, і вона задається в одному місці. Застосунок, лендінг,
  маніфест PWA та іконки похідні від неї й перевіряються тестом. Режим і палітра, які вибрав
  користувач, видно вже в першому кадрі.
- Усі пари «текст / фон» у шести палітрах і двох режимах проходять WCAG AA. Текст на
  акцентному фоні має власний колір (у темному режимі темний), а чотири світлі акценти трохи
  темнішають.
- Одна шапка однакової висоти на всіх сторінках, крім входу, з трьома варіантами: для
  користувача, для анонімного відвідувача й для адмінки. Шапка нейтральна, акцент лише на діях
  і фокусі. Статус з'єднання видно лише тоді, коли з ним проблема.
- Кнопка «Назад» вписується в шапку, має тематичну stroke-іконку й завжди веде всередину
  застосунку.
- Нова сторінка Dashboard (uk «Огляд») — стартова після входу. Вона показує привітання,
  переходи до розділів, лічильник непрочитаних сповіщень, адмінку для staff і нагадування
  підтвердити email. Пункт «Dashboard» стоїть першим у меню, логотип теж веде на Dashboard.
- Дизайн-токени (поверхні, відступи, типографіка в `rem`, радіуси, рух, фокус) і спільні
  примітиви поступово замінюють локальні стилі на сторінці акаунта, у модалках входу, у
  підтримці, сповіщеннях, адмінці, службових і юридичних сторінках.
- Підписи інтерфейсу: «Режим» і «Палітра» замість «Тема» в усіх трьох мовах.
- Шрифт Inter роздається самим застосунком і доступний офлайн; зовнішніх шрифтових доменів у
  CSP немає.

## User Stories

### Прокрутка

1. As a signed-in user, I want to scroll the account page to its last section, so that I can
   reach sign-in security, sessions and appearance settings.
2. As a signed-in user, I want the header to stay at the top while the page scrolls, so that
   navigation is always one tap away.
3. As a user following a notification link to `/account#sessions`, I want the sessions section
   to open fully visible, so that I don't have to look for it under the header.
4. As a user in the support chat, I want the message field to stay visible at the bottom while
   only the conversation scrolls, so that I can always type a reply.
5. As a user on the notifications page, I want to scroll down and press «Показати ще», so that
   I can load older notifications without the list jumping back to the top.
6. As a user who opened a notification and pressed «Назад», I want to return to the same place
   in the list, even below the notifications I loaded with «Показати ще», so that I don't lose
   my position.
7. As a user on a phone with the largest font size, I want the sign-in screen to scroll, so
   that the sign-in buttons are reachable.
8. As a reader of a short legal page, I want no empty scroll area below the text, so that the
   page feels finished.
9. As a staff member, I want the admin sidebar to stay fixed while the page content scrolls, so
   that I can switch admin pages at any time.

### Палітра, режим, перший кадр

10. As a visitor who has not chosen a palette, I want the app to look like the landing page
    (ocean), so that the product feels like one brand.
11. As a new user whose profile has no palette, I want to see ocean after signing in, so that
    the colour does not change when I sign in.
12. As a user who chose the rose palette and dark mode, I want them to appear in the very first
    frame, so that the page does not flash in another palette or mode.
13. As a user who installed the app as a PWA (including on iOS), I want the system bar, the home
    screen icon and the splash screen in the default palette, so that the app matches its own
    interface.
14. As a user in dark mode, I want the palette swatches to show their dark shades on a dark
    surface, so that I can compare palettes as they will look.
15. As a user with low vision, I want every text on a button, link and page to meet WCAG AA in
    every palette and mode, so that I can read it.
16. As a user, I want the settings and the menu to say «Режим» and «Палітра», so that I
    understand which of the two settings I am changing.
17. As a maintainer, I want a test to fail when someone changes the ocean palette without the
    landing, the PWA icons and the manifest, so that the brand colour cannot drift again.

### Модалки входу

18. As a visitor signing in, I want a clear gap between «Увійти» and «Продовжити з passkey», so
    that I don't press the wrong one.
19. As a visitor, I want the secondary button outlined in my palette, so that it looks part of
    the product and not disabled.
20. As a visitor resetting a password, I want the same button spacing in the recovery flow, so
    that all auth forms behave alike.

### Шапка й кнопка «Назад»

21. As a user, I want the header to have the same height on every page, so that the layout
    does not jump when I navigate.
22. As a staff member, I want the admin area to use the same header with an exit to the
    Dashboard, so that I don't learn a second navigation.
23. As an anonymous visitor on a legal or service page, I want a header with the logo and a way
    back, so that I am not stranded.
24. As a signed-in user reading the terms, I want my usual header with the bell and the menu,
    so that I stay inside my session.
25. As a user in a recovery session, I want a header without the bell, the connection status
    and the Dashboard item, so that I am not offered things I cannot use yet.
26. As a user, I want the «Назад» button to fit inside the header with a clear chevron icon in
    my palette, so that it looks native.
27. As a user who opened `/account` from an email, I want «Назад» to take me to the Dashboard
    and not to the email client, so that I stay in the app.
28. As a user going Dashboard → account, I want «Назад» to return to the Dashboard, so that the
    button means what it says.
29. As a signed-in user whose previous page was the sign-in screen, I want «Назад» to skip it,
    so that I don't land on a sign-in form while already signed in.
30. As a keyboard user, I want a visible focus ring on «Назад» and the header controls, so that
    I can see where I am.
31. As a user, I want the connection status hidden while everything works, and visible as
    «Reconnecting…» or «Offline» only after a drop, so that the header is calm but honest.

### Dashboard і переходи після входу

32. As a user signing in with the form, I want to land on the Dashboard, so that I see an
    overview first.
33. As a user who was sent to sign-in from a protected page, I want to return to that page after
    signing in, so that I continue what I was doing.
34. As a user signing in with OAuth after starting from a protected page, I want to return to
    that page, so that the provider round trip does not lose my place.
35. As a user who confirms an OAuth link, I want to continue to my saved page or the Dashboard,
    so that confirming behaves like signing in.
36. As a user opening the app with a valid session at `/` or `/login`, I want to go straight to
    the Dashboard, so that I don't see the sign-in screen.
37. As a user opening a deep link with a valid session, I want to stay on that page, so that
    links work.
38. As a user in a recovery session, I want any page to send me to the account's recovery
    wizard, so that I restore my second factor first.
39. As a staff member refused for the staff MFA rule, I want to land on the account's security
    section with the reason, so that I know what to fix.
40. As a user without admin permissions opening an admin address, I want to land on the
    Dashboard, so that I am not shown an error page.
41. As a security-minded user, I want unsafe `?redirect=` values ignored, so that a link cannot
    send me outside the app.
42. As a user on the Dashboard, I want a greeting with my avatar and name, so that I know which
    account I am in.
43. As a user, I want Dashboard cards that lead to the account, notifications and support, so
    that every section is one tap away.
44. As a user with unread notifications, I want their count on the notifications card, so that I
    know there is something new.
45. As a user with an unverified email, I want a reminder on the Dashboard, so that I verify it.
46. As a staff member, I want an admin card listing only the admin pages my role may open, so
    that I don't click into refusals.
47. As a regular user, I want no admin card, so that the Dashboard shows only what is mine.
48. As a user, I want «Dashboard» first in the menu and marked as the current page when I am on
    it, so that I can always get back.
49. As a user, I want the account to appear in the menu once, as «Мій акаунт», so that the menu
    has no duplicates.
50. As a user on any signed-in page, I want the logo to take me to the Dashboard, so that it
    works like a home button.
51. As a user who clicks an account link in an email, I want it to still open the account
    page, so that existing emails keep working.
52. As a user, I want the Dashboard labelled «Огляд» in Ukrainian, «Przegląd» in Polish and
    «Dashboard» in English, so that it reads naturally.

### Преміальний вигляд

53. As a user, I want calm neutral surfaces with the palette only on the main actions, active
    items and focus, so that the interface looks refined in all six palettes.
54. As a user who enlarged the font size, I want every heading and label to scale, so that the
    setting works everywhere.
55. As a user sensitive to motion, I want transitions reduced when my system asks for it, so
    that the interface does not move needlessly.
56. As a user on a desktop, I want the account settings in two columns with section navigation,
    so that I can find a setting quickly. (feat-334: the columns are the navigation and the
    sections; inside a section the description sits above its card, as on a phone.)
57. As a user on a phone, I want the account settings in one column, so that nothing is
    cramped.
58. As a user, I want input fields with a neutral background and an accent focus, so that I can
    see which field is active.
59. As a user, I want my email verification status shown as a badge with a resend action, so
    that I understand it at a glance.
60. As a user of the sign-in modals, I want a clear hierarchy (main, outlined, social), so that
    I know which action is primary.
61. As a user of support and notifications, I want cards, empty states and skeletons while
    loading, so that the pages never look broken.
62. As a staff member, I want admin tables with uniform density, sticky headers and role and
    status badges, so that I can scan them.
63. As a reader of legal and service pages, I want a narrow text column with reading
    typography, so that long text is comfortable.
64. As a user, I want consistent icons in one stroke style, so that the interface looks
    coherent.

### Шрифт і офлайн

65. As a privacy-conscious user, I want fonts served by the app itself, so that no third party
    sees my visit.
66. As a user of the installed app offline, I want Inter to render, so that the app looks the
    same without a network.

### Супровід

67. As a maintainer, I want the post-sign-in destination defined in one place, so that a new
    flow cannot hard-code the account page by mistake.
68. As a maintainer, I want a test that lists every place allowed to link to the account page,
    so that a new link is a deliberate choice.
69. As a maintainer, I want the cold-start budget of the sign-in page to stay green, so that the
    redesign does not slow the first visit.

## Implementation Decisions

**Прокрутка.**

- Вміст сторінки рендериться в окремому контейнері прокрутки під шапкою, а контейнер застосунку
  більше не прокручується.
- Прокрутка типова. Маршрут, що має власний контейнер прокрутки, оголошує це прапором у meta:
  лише підтримка й адмінка. Старий прапор `scrollable` прибирається.
- Сповіщення стають звичайною сторінкою, їхній внутрішній контейнер прокрутки прибирається.
- Повторне читання списку сповіщень при поверненні на сторінку оновлює голову списку й зберігає
  вже завантажений хвіст. Нові записи додаються згори без дублів, наявні оновлюються, курсор
  наступної порції лишається. Повна заміна лишається для перемикання «лише непрочитані» і зміни
  акаунта. Інакше позиція нижче першої порції не відновлюється.
- Жоден елемент усередині контейнера вмісту не має висоти `100dvh`. Статичні сторінки беруть
  мінімальну висоту від контейнера.
- Позицію прокрутки контейнера вмісту зберігає й відновлює власний хук роутера за ключем запису
  історії. Для асинхронних сторінок він чекає першого рендеру даних з обмеженням за часом.
- Секції-якорі мають невеликий верхній відступ прокрутки, без компенсації висоти шапки.

**Палітра, режим, перший кадр, контраст.**

- `DEFAULT_COLOR_THEME` у `shared` стає ocean. Збережені палітри не змінюються, міграції немає.
- Акцентні змінні існують лише в правилах палітр. Правила темних палітр отримують ще й
  селектор нащадка, щоб зразок палітри всередині сторінки показував темний відтінок.
- Плагін продукту збірки (той, що вже генерує маніфест і правки HTML) бере дефолтну палітру зі
  стилів і пише її в `index.html` (атрибут палітри, `theme-color`, колір плитки) та в маніфест
  (`theme_color`, `background_color`).
- Той самий плагін генерує скрипт першого кадру. Це IIFE з TS-джерела ключів налаштувань,
  спільного зі стором стану. У dev скрипт віддається через сервер, у build — як asset. Він
  входить у згенеровані публічні файли й у список precache. Другого entry збірки немає: перевірка
  бюджету холодного старту вимагає рівно один. Скрипт синхронний, у `<head>`, читає кеш
  налаштувань акаунта або пристрою й ставить палітру, режим і розмір шрифту, без мережі.
  Невідомі значення ігноруються. CSP не змінюється (`script-src 'self'`). Його розмір явно
  додається до бюджету холодного старту сторінки входу, бо бюджет рахує лише JS-чанки збірки.
- Зразки палітр на сторінці акаунта беруть колір із CSS через внутрішній елемент з атрибутом
  палітри. Hex-кольорів у TS немає, назви палітр переїжджають у локалі.
- Нові токени: колір акцентного тексту (`--accent-hover` у світлому режимі, `--accent-color` у
  темному) і колір тексту на акцентному фоні (білий у світлому режимі, темний у темному). На
  них переходять основні кнопки, вторинні контурні кнопки й посилання. Наведення не міняє колір
  тексту на акцент, що не проходить контраст: воно показується підкресленням або фоном.
- Растрові PWA-ресурси (іконки Apple, іконки й maskable-іконки маніфесту, бейдж, заставки iOS
  та Android) генерує скрипт із SVG-джерел, бо генератора досі немає. Після зміни ocean їх
  перегенеровують тим самим скриптом.
- Чотири світлі акценти (ocean, mint, rose, sunset) мінімально темнішають до контрасту
  ≥ 4.5:1 з білим. Похідні rgba-відтінки перераховуються.
- Підписи інтерфейсу: «Режим» і «Палітра» в en, uk, pl. Ключі в коді (`theme`, `colorTheme` і
  ключі локалей) не змінюються, додається ключ заголовка палітри.

**Шапка.**

- Одна шапка з трьома варіантами, вибір за одним правилом: адмінка — для маршрутів адмінки;
  для користувача — коли є користувач, на будь-якому іншому маршруті, зокрема публічному; для
  анонімного відвідувача — інакше. У сесії відновлення варіант для користувача без дзвоника,
  статусу з'єднання й пункту Dashboard.
- Шапка вантажиться асинхронно, бо на сторінці входу її немає. Це залишає запас бюджету
  холодного старту.
- Висота шапки — один токен з двома значеннями (десктоп і мобільний). Адмінка втрачає власну
  шапку й кнопку виходу. Контраст hover у бічному меню адмінки виправляється.
- Шапка нейтральна: поверхня з розмиттям і тонкою межею.
- Статус з'єднання показується лише після першого відкриття з'єднання, коли воно
  перепідключається або закрите.
- Спільний примітив іконок (stroke, `currentColor`, без нової залежності) з'являється разом із
  шапкою.

**Навігація (новий модуль).**

- Один чистий модуль вирішує, куди йти після входу і куди веде «Назад». Він не залежить від
  роутера й стору, отримує стан аргументами й повертає ціль. Інтерфейс:
    - `resolveSignedInTarget({ redirectQuery, storedOAuthTarget, recovery, kind })` → ціль;
      `kind` — вхід формою, старт із чинною сесією (зокрема повернення OAuth) або
      підтвердження OAuth-зв'язки;
    - `resolveBackTarget({ historyBack, signedIn })` → `back` або ціль запасного маршруту;
    - константа стартової адреси для користувача, що увійшов (Dashboard).
- Правило пріоритету після входу:
    - сесія відновлення → сторінка акаунта;
    - вхід формою → безпечний `redirect`, інакше Dashboard; OAuth-ціль незавершеного входу
      стирається;
    - старт або повернення OAuth → безпечний `redirect`, потім збережена OAuth-ціль
      (≤ 10 хв), потім Dashboard.
- «Назад» робить крок назад в історії, лише якщо попередній запис — адреса застосунку і не
  сторінка входу для користувача, що увійшов. Інакше — заміна адреси на запасний маршрут:
  Dashboard для користувача, корінь для аноніма.
- На повернення OAuth відповідає лише ініціалізація застосунку. Сторінка входу тільки чистить
  query й запускає ініціалізацію, двох конкурентних переходів більше немає. Пріоритет для
  старту й повернення OAuth однаковий, і так він записаний і в плані: безпечний `redirect`,
  потім збережена OAuth-ціль, потім Dashboard. OAuth повертає без `redirect`, тож зазвичай
  діє збережена ціль.
- Модуль навігації з'являється з шапкою (правило «Назад», запасна адреса — сторінка акаунта) і
  доповнюється правилом переходу після входу разом із Dashboard. Тоді ж запасна адреса стає
  Dashboard.
- Guard роутера переводить сесію відновлення з будь-якого захищеного маршруту, крім сторінки
  акаунта, на сторінку акаунта.
- На сторінку акаунта і далі ведуть: сесія відновлення, відмова staff MFA, «Перейти в акаунт»
  після підтвердження email, «Мій акаунт» у меню й посилання в листах бекенду. Роль без
  дозволів адмінки тепер іде на Dashboard.

**Dashboard.**

- Новий лінивий захищений маршрут `/dashboard`. Перша версія без нових запитів:
    - привітання з даних користувача;
    - картки-переходи (акаунт, сповіщення з лічильником зі стору сповіщень, підтримка);
    - картка адмінки зі сторінками, доступними ролі, — лише для staff;
    - нагадування про непідтверджений email.
- Картка «Безпека» (сесії, MFA, passkey) — окрема пізніша фіча з власними станами
  завантаження, помилки й порожнечі.
- Меню: «Dashboard» першим у навігації, з позначкою поточної сторінки, лише для того, хто
  увійшов, і поза сесією відновлення. Дубль акаунта з навігації прибирається.

**Дизайн-токени й примітиви.**

- Мінімальні токени шапки (поверхні, тонка межа, кільце фокусу, висота шапки) з'являються
  разом із шапкою. Старі імена фонів стають аліасами нових поверхонь.
- Решта токенів (відступи, типографіка в `rem`, радіуси, рух із `prefers-reduced-motion`)
  з'являється окремою фічею разом зі зведенням дублів глобальних стилів і розширенням кнопки
  (розміри, ghost).
- Нові примітиви з'являються разом із першим споживачем: заголовок сторінки й картка — з
  Dashboard; поле, список вибору й бейдж — зі сторінки акаунта. Модалки входу не переносяться
  на загальний примітив модалки.

**Шрифт.**

- Підмножини Inter (latin, latin-ext, cyrillic) лежать статичними `woff2` у публічній теці зі
  стабільними іменами і підключаються через `@font-face` з `unicode-range`. Вони потрапляють у
  precache, CSP не дозволяє Google Fonts, документація безпеки й розгортання оновлюється.

**Порядок поставки:** див. граф фіч у плані. Спершу прокрутка з кнопками авторизації і палітра
з першим кадром та контрастом, далі шапка, Dashboard, токени, екрани, шрифт.

## Testing Decisions

**Що таке добрий тест тут.** Він перевіряє те, що бачить користувач або що потрапляє в
артефакт збірки: геометрію, видимість, адресу після дії, атрибути `<html>` у першому кадрі,
контраст обчислених кольорів. Він не перевіряє внутрішні стани компонентів, імена класів чи
порядок викликів, якщо їх не видно ззовні.

**Межа A — e2e mock (головна).** Застосунок у браузері, API підроблено наявною фікстурою mock-e2e
(відповіді на `page.route`, запит без відповіді валить тест). Перевіряє:

- **Прокрутка:**
    - хто прокручується;
    - шапка у вікні;
    - якір не під шапкою;
    - поле вводу підтримки видно;
    - «Показати ще» досяжна;
    - позиція після «Назад», зокрема нижче другої порції сповіщень після «Показати ще»;
    - немає зайвої прокрутки статичних сторінок;
    - на 1280×800 і 375×667, зі шрифтом 16 і 20.
- **Шапка:** однакова висота на сторінках кожного варіанта на двох ширинах; варіанти для
  аноніма, користувача, адмінки й сесії відновлення.
- **«Назад»:** кожен PR перевіряє сценарії, можливі після його злиття. З шапкою: прямий вхід
  на підтримку → «Назад» на сторінку акаунта; сповіщення → акаунт → «Назад». З Dashboard:
  вхід → Dashboard → акаунт → «Назад»; прямий вхід на акаунт → «Назад» на Dashboard.
- **Вхід:**
    - кілька рядків матриці переходів (вхід формою, `?redirect=`, повернення OAuth з однією
      навігацією, сесія відновлення);
    - меню й логотип ведуть на Dashboard.
- **Перший кадр:** тест утримує відповідь на головний JS-файл застосунку і перевіряє `<html>`.
  Зі збереженими палітрою й режимом атрибути вже стоять, без збережених — ocean; з утриманим
  скриптом першого кадру тест падає. Перевірка в `DOMContentLoaded` не годиться: модульний
  скрипт виконується раніше, і її пройшов би стор без скрипта першого кадру.
- **Модалки входу:** відступ між кнопками ≥ 8px; вторинна кнопка не сіра.
- **Dashboard:** картки, лічильник, картка адмінки лише для staff, нагадування про email.

Прецеденти: специ mock-e2e входу, сповіщень, адмінки; специ геометрії мобільної розкладки;
спека клавіатури шапки. Зміни адреси після входу підтверджує й наявний live-e2e переходу після
входу. Перевірку CSP дає наявний CSP-e2e.

**Межа B — артефакти збірки.** Наявні тести плагіна продукту й набору precache service
worker'а плюс новий тест палітр, що читає стилі:

- згенерований HTML і маніфест дорівнюють дефолтній палітрі зі стилів;
- скрипт першого кадру є серед згенерованих файлів і в precache; збірка має один entry; його
  вага входить у бюджет холодного старту;
- ключі скрипта першого кадру збігаються з ключами стору;
- узгодженість лендінга, плитки, `favicon` і SVG-джерел іконок і заставок за ролями кольорів;
- пікселі PNG-іконок і заставок (фон і знак у відомих точках) дорівнюють палітрі ocean з
  малим допуском; декодування через вбудований `zlib`;
- контраст WCAG для 6 палітр × 2 режими. Текст (4.5:1): текст на акценті в спокої й при
  наведенні, акцентний текст на фонах, основний і вторинний текст на фонах. Не текст (3:1):
  акцентні межі й кільце фокусу на фонах. Жодне правило наведення не ставить на текст акцент,
  що не проходить;
- шрифти в precache лежать у публічній теці.

Межа A також покриває стор сповіщень через сторінку. Його наявні unit-тести оновлюються під
злиття замість заміни, з окремими випадками для перемикання «лише непрочитані» і зміни
акаунта.

Прецеденти: тест плагіна продукту, тест набору precache service worker'а, бюджет холодного
старту.

**Межа C — модуль навігації (нова).** Unit-тест покриває всю матрицю переходів після входу й
усі сценарії «Назад» таблицею вхідних станів і очікуваних цілей. Сюди ж належить тест білого
списку місць, яким дозволено посилатися на сторінку акаунта. Прецеденти: unit-тести безпечного
redirect, збереженої цілі після входу й публічної адреси.

**Поза межами A–C — лише де e2e не дістає:** підписи меню й налаштувань у трьох мовах, стани
`UiButton` і нових примітивів, сітка Dashboard, якщо геометрію дешевше перевірити компонентно.

**Вигляд:** локальний `test:visual` порівнює до й після кожної видимої зміни. PNG у
репозиторій не потрапляють.

## Out of Scope

- Нові ендпоінти бекенду; картка «Безпека» Dashboard у першій версії (окрема фіча).
- Зміна назв ключів у коді, у профілі чи в API (`theme`, `colorTheme`); міграції даних.
- Перенесення модалок входу на загальний примітив модалки.
- Нові палітри чи режими; зміна набору палітр.
- Зміни посилань у листах бекенду: вони й далі ведуть на сторінку акаунта.
- PNG-знімки в репозиторії й візуальна регресія в CI.
- Редизайн лендінга, крім узгодження його кольорових токенів із палітрою.

## Further Notes

- Застосунок — шаблон без продакшну, зворотна сумісність не потрібна. Дефолтна палітра
  змінюється без міграції.
- Бюджет холодного старту сторінки входу має запас менше 3 KB gzip. Асинхронна шапка повертає
  запас, і кожна фіча фіксує заміри до й після.
- Сесія відновлення не відкриває WebSocket. Будь-яка частина шапки чи Dashboard, що залежить
  від з'єднання, у ній прихована.
- ADR не потрібні: жодне рішення не важко скасувати пізніше.
