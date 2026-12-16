---
sidebar:
    group: packages
    order: 25
---

# Архітектура фронтенду

Уявіть, що ви відкрили сповіщення в новій вкладці. Список ще не завантажився. Звідки застосунок знає, куди вас перевести? Розглянемо, як сторінка отримує посилання від сервера й передає результат іншим частинам інтерфейсу.

## Як запускається застосунок

[main.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/main.ts) готує мову інтерфейсу, створює застосунок Vue і підключає Pinia, Vue Router та переклади. Vue відображає кореневий компонент [App.vue](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/App.vue) в елементі `#app`.

`App.vue` запитує [дані сесії](/guide/architecture). [Vue Router](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/router/index.ts) зіставляє адресу зі сторінкою. Для захищених сторінок він чекає на завершення ініціалізації. Якщо потрібен вхід, маршрутизатор зберігає адресу для повернення після входу. Права на самі дані перевіряє бекенд.

## Від адреси до запиту

```mermaid
flowchart TD
    R["Vue Router · вибір сторінки"] --> V["NotificationOpenView.vue"]
    V -->|markRead| S["Pinia · стан сповіщень"]
    S --> A["notificationsApi.markRead"]
    A --> C["callApi · формує запит"]
    C --> B["baseApi · надсилає запит"]
    B <-->|HTTP| H["Бекенд"]
```

1. Адреса `/notifications/:id/open` відкриває [NotificationOpenView.vue](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/views/NotificationOpenView.vue). Замість `:id` в адресі стоїть ідентифікатор конкретного сповіщення. Сторінка читає його й викликає `store.markRead(id)`.
2. [Сховище Pinia](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/stores/notifications.ts) містить стан, спільний для кількох компонентів, зокрема кількість непрочитаних сповіщень. Воно викликає [notificationsApi.markRead](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/endpoints/notifications.ts).
3. [callApi](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) підставляє ідентифікатор у [контракт запиту](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/notifications.ts). [baseApi](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/base-api.ts) працює із сесією та [CSRF-токеном](/guide/csrf) і надсилає `POST /api/notifications/:id/read`.
4. Сервер повертає кількість непрочитаних сповіщень і посилання, якщо воно є. Сховище оновлює стан, а сторінка переходить за посиланням. Якщо посилання немає, відкривається список сповіщень.

Зверніть увагу на дві адреси. Шлях із `/open` вибирає сторінку в браузері. Запит із `/read` змінює стан сповіщення на сервері. Якщо сервер повертає `404`, сторінка відкриває список із параметром `notice=gone`. Для інших помилок використовується `notice=error`.

## Де змінювати код

Усі шляхи в таблиці починаються з `packages/frontend/src/`.

| Завдання                                                           | З чого почати                                                                                                                                         |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Змінити адресу сторінки або умови переходу                         | `router/index.ts`                                                                                                                                     |
| Змінити вміст сторінки або повторно використати елемент інтерфейсу | `views/` для сторінки, `components/` для елемента                                                                                                     |
| Поділитися станом між сторінками                                   | `stores/` для сховища Pinia                                                                                                                           |
| Повторно використати логіку Vue, наприклад вибір мови              | `composables/` для функцій на кшталт [useLocale](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useLocale.ts) |
| Додати виклик HTTP API                                             | Знайдіть [контракт](/shared/) і використайте `callApi` у `src/endpoints/<домен>.ts`                                                                   |
| Додати екран над згенерованим ресурсом                             | `pnpm gen:screen <назва>` після `pnpm gen:resource <назва>`: [Додати екран](/frontend/adding-a-screen)                                                |
| Додати або змінити текст інтерфейсу                                | `locales/` (`en.ts`, `uk.ts`, `pl.ts`)                                                                                                                |
| Додати необов’язкову можливість, яку профіль `base` може не мати   | `modules/<name>/`, наприклад `modules/push`                                                                                                           |

## Шар API

Усі HTTP-виклики проходять через два файли в `utils/`. [api-client.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) перетворює спільний контракт на типізований виклик: підставляє параметри шляху, а типи запиту, тіла й відповіді перевіряє TypeScript під час компіляції. Під час виконання контракт — це лише метод і шлях, тому схеми в бандл не потрапляють. [base-api.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/base-api.ts) надсилає запит. Він також обробляє [CSRF-токен](/guide/csrf), поновлення сесії, застарілу відповідь `401`, зміну акаунта та скасування запитів. Компонент ніколи не викликає `fetch` сам. `src/endpoints/` групує виклики за доменами для сховищ і сторінок.

Ці випадки впливають один на одного, тому змінюйте `base-api.ts` обережно й залишайте його публічні функції без змін. Тести лежать у `utils/__tests__/`: [поновлення сесії](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/__tests__/base-api-session-renewal.spec.ts), [CSRF](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/__tests__/base-api-csrf.spec.ts) і [MFA для персоналу](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/__tests__/base-api-staff-mfa.spec.ts). Після змін виконайте `make test PKG=frontend`.

Сьогодні `views/`, `components/` і `stores/` згруповані за типом файлу. Коли в продукті буде багато бізнес-доменів, кладіть сторінки, компоненти й сховище нового домену разом. Наявний код переносити не потрібно.

**Спробуйте самі.** Якщо у вас є сповіщення, відкрийте інструменти розробника, виберіть **Network** і відкрийте сповіщення. Знайдіть запит із закінченням `/read`. Порівняйте поле `unreadCount` у відповіді з лічильником в інтерфейсі. Якщо сповіщень немає, простежте цей самий шлях у коді від `store.markRead(id)`.

Далі можна переглянути [огляд фронтенду](/frontend/) або [архітектуру бекенду](/backend/architecture).
