# Гігієна збірки, лінту й CI фронтенду (feat-307)

**Статус:** до виконання (2026-12-01). Практичні покращення після feat-293…feat-306, відсортовані за
користь / зусилля. Рішення власника: окремий workflow для додаткових e2e-наборів (див. п. 2.3);
зливання PR — після зелених перевірок.

Уже зроблено раніше: `BUILD_TIMESTAMP` у `packages/frontend/vite.config.ts` — рядок
(`JSON.stringify(String(Date.now()))`, feat-306), як у `vite.sw.config.ts` і `src/env.d.ts`.

## 1. Збірка

1. **Один список цільових браузерів.** Масив `['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14']`
   продубльовано в `vite.config.ts`, `vite.sw.config.ts` і `vite.theme-boot.ts`. Винести в один модуль
   (наприклад `packages/frontend/vite.targets.ts`) й імпортувати в усіх трьох; тест, що всі три збірки
   беруть його.
2. **Одна мітка `BUILD_TIMESTAMP` на реліз.** Застосунок і `service-worker.js` збираються окремими
   викликами Vite й зараз отримують різні `Date.now()`. Брати значення зі змінної середовища
   (наприклад `BUILD_TIMESTAMP`), якщо її задано, інакше `Date.now()`; скрипт `build` фронтенду задає її
   один раз для обох збірок. Перевірка: після `pnpm --filter frontend build` мітка в app-бандлі й у
   `service-worker.js` однакова.

## 2. Перевірки e2e-наборів

1. **typecheck.** Скрипт `typecheck` (`packages/frontend/package.json`) перевіряє `e2e`, `e2e-security`,
   `e2e-live`, `e2e-stale-build`, `e2e-visual`, але не `e2e-csp`. Додати
   `tsc --noEmit -p e2e-csp/tsconfig.json`.
2. **ESLint.** Правила `eslint-plugin-playwright` у `packages/frontend/eslint.config.ts` діють лише на
   `e2e/**` і `e2e-csp/**`. Поширити на `e2e-live/**`, `e2e-security/**`, `e2e-stale-build/**`,
   `e2e-visual/**`; виправити те, що правила знайдуть (без вимкнення правил, крім обґрунтованих
   локальних випадків).
3. **CI.** `test:e2e:security`, `test:e2e:csp` (enforce і report-only) і `test:e2e:stale-build` зараз не
   запускаються в CI. Новий workflow `.github/workflows/e2e-extra.yml`:
    - `pull_request` лише за змін у `packages/frontend/**`, `packages/shared/**`, `packages/backend/src/**`
      (CSP, заголовки), `scripts/**`, самому workflow і lockfile;
    - `schedule` (щоночі) і `workflow_dispatch`;
    - окремі jobs для трьох наборів; CSP — з сервісами PostgreSQL і Redis, як у наявних workflow;
    - не required check; звіти Playwright — артефактами при падінні.
      Оновити список workflow в `AGENTS.md` і документацію CI (обидві локалі), якщо вона перелічує workflow.

## 3. Прибрати `shared-components.css` і `--app-font-scale`

1. `packages/frontend/src/shared-components.css` імпортується в `src/main.ts` і вантажиться на кожному
   холодному старті, хоча його `.btn-*` класи лишилися у трьох місцях:
   `components/UpdateNotification.vue`, `components/admin/KnowledgeBaseArticleForm.vue`,
   `views/admin/AdminKnowledgeBaseView.vue`. Перевести їх на `UiButton`, перевірити інші класи файлу на
   використання, видалити файл та імпорт.
2. Замінити решту ~27 входжень `var(--app-font-scale)` (`calc(Npx * var(--app-font-scale))`) на токени
   розміру в `rem` (feat-297); прибрати змінну, якщо вона більше не потрібна (`--app-font-size` на `<html>`
   лишається — від нього рахуються `rem`). Масштабування шрифту 14 → 20 має й далі працювати
   (`e2e/mock/font-scale.spec.ts`).
3. Заміряти холодний старт `/login` до й після (`check-cold-start`).

## Перевірки (Definition of Done)

`make check` (з `check-cold-start`), `pnpm --filter frontend test:e2e`, `test:e2e:csp`,
`test:e2e:security`, `test:e2e:stale-build` локально, `test:visual` до й після для екранів з
`.btn-*` і масштабом шрифту, `pnpm docs:build && pnpm docs:verify` за змін документації; у CI —
`quality`, `e2e`, `e2e-live`, `test-pg`, `test-redis` і новий workflow зелені.
