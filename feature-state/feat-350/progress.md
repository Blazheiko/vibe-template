# feat-350: the page scrolls in the window, a sticky header

Owner: Blazheiko. Branch: `refactor/feat-350-window-scroll`. Registry: #1125.
Plan: `docs/plan/window-scroll-plan.md`; task list: `docs/plan/window-scroll-tasks.md`.

## Current state

T0–T4 done (three-engine e2e projects; `findHashTarget`; `scroll-restore.ts`, not wired yet; CSS
switched to the window). Next: T5 (router wiring, anchor offset, delete `main-scroll.ts`, e2e on the
window). Until T5 the scroll e2e specs listed under T4 are red, by design.

| Task | Status |
| ---- | ------ |
| T0   | done   |
| T1   | done   |
| T2   | done   |
| T3   | done   |
| T4   | done   |
| T5   | —      |
| T6   | —      |
| T7   | —      |
| T8   | —      |
| T9   | —      |
| T10  | —      |
| T11  | —      |
| T12  | —      |

## Environment

- Machine: Apple M1 Pro, MacBookPro18,1, macOS 27.2.1. Playwright 1.64.1.
- **Local Playwright-Firefox does not start** on this machine: `browserType.launch` → Firefox exits
  with `Could not find profile folder` (firefox-1555 and firefox-1543, also when run directly with an
  existing `-profile` dir, also outside the sandbox; `playwright install --force firefox` did not
  help). Decision (owner, 2026-12-05): the Firefox runs (`mock-firefox`) go through the official
  Linux image `mcr.microsoft.com/playwright:v1.64.1-noble` in Docker; chromium (`mock`) and WebKit
  (`mock-webkit`) run locally. Runner (local helper, not in the repo): the repo is mounted read-only
  and rsynced into a container volume without `node_modules`/`dist`, Node 24.22.2 + pnpm 9.15.0,
  `pnpm install --frozen-lockfile`, `shared` built, then `playwright test --reporter=line <args>`.
  Use `--project=<name>` (with `=`; a bare `--project` swallows the file arguments).
  Check: `install-app-firefox.spec.ts` (needs Firefox) and `page-scroll.spec.ts` in `mock` in the
  container — 17 passed (33 s).

## Baseline (dev @ 9a197809, 2026-12-05)

- `./init.sh`: first run red on one backend test,
  `upload-limits.transport.spec.ts` › "does not buffer 20 parallel 50 MiB uploads" (load average 15
  at the time); the file alone 3/3 green; second `./init.sh` green (3 min 06 s): backend 4140,
  frontend 1882, landing 103, api-playground 129. Timing-sensitive under load, unrelated to the
  frontend.
- `pnpm --filter frontend test`: 133 files, 1882 tests.
- `pnpm --filter frontend test:e2e` (local, 1 min 17 s wall): 270 passed, 4 failed — all four are
  the Firefox launch failure above (`[firefox]` mobile-layout ×2, vue.spec, `[mock]`
  install-app-firefox). Tests per project (`--list`): chromium 3, firefox 3, webkit 3,
  Mobile Safari 3, mock 253 (38 files), sentry 9.
- Scroll scenarios in `mock` (`--list`): page-scroll 16, app-header 28, account-layout 7,
  admin-tables 5, admin-staff-mfa 3.
- `e2e-visual` baselines: `pnpm --filter frontend test:visual --update-snapshots` on 9a197809, 64
  snapshots, 64 passed (1 min 17 s), this machine.

## Findings to keep (engines, reload, anchoring)

- T1, projects `mock-firefox` / `mock-webkit` (`SCROLL_SPECS` in `playwright.config.ts`, same
  webServer, port 4174 and `dist-e2e-mock` as `mock`). `--list`: 59 tests each (page-scroll 16,
  app-header 28, account-layout 7, admin-tables 5, admin-staff-mfa 3); `mock` unchanged, 253
  tests in 38 files.
- Existing scroll specs before any scroll change (still `.app-main`):
    - `mock-webkit` (local): 59 passed, 0 failed.
    - `mock-firefox` (Docker): 58 passed, 1 failed: page-scroll › "`.app-main` scrolls, "show
      more" is reachable…": `toBeInViewport` of `notifications-more` after one
      `mouse.wheel(0, 5000)`. **Engine, not `.app-main`:** Firefox moves `.app-main` only ~577 px
      per wheel event whatever the delta, and scrolls smoothly (`scrollTop` 1161 → 1161 right
      after the event, 1738 after 1.5 s; max 2241). Fix in the test: wheel inside
      `expect(...).toPass()` until the button is in the viewport (no `skip`).
    - After the fix: `mock-firefox` 59 passed (Docker); `mock` + `mock-webkit` 118 passed
      (local).
    - No failures caused by `.app-main` itself: the specs still assert `.app-main` scrolling;
      they are switched to the window in T5.
- T2 (`findHashTarget`, Р5): the id is `route.hash.slice(1)` (vue-router decodes the fragment
  once) and is looked up with `getElementById`, no selector, no second decode. `scrollToHash` takes
  the id or the hash (strips `#`). Callers: `router/index.ts` passes `to.hash.slice(1)` through
  the `createMainScroll` binding (`main-scroll.ts` still hands over the hash until T5);
  `UserAccount.vue` `goToSection` compares and passes `route.hash.slice(1)`. Stubs with only
  `querySelector` in `main-scroll.spec.ts` switched to `getElementById`.
    - Red first: `scroll-to-hash.spec.ts` 8 failed / 4 passed; green 12/12.
    - `pnpm --filter frontend test -- scroll-to-hash main-scroll`: 2 files, 33 passed.
    - `pnpm --filter frontend test`: 133 files, 1891 passed (baseline 1882 + 9 new).
    - `pnpm --filter frontend typecheck` clean; eslint and prettier clean on changed files.
    - e2e `mock`: `page-scroll.spec.ts` 16 passed (incl. `/account#sessions`);
      `account-layout.spec.ts` 7 passed (section links, `UserAccount.vue` changed).
- T3 (`src/router/scroll-restore.ts`, Р4/Р5; not wired anywhere until T5).
  `createScrollRestore({ win, doc, watchContent, scrollRange?, waitMs? })` →
  `{ behavior, cancel, listenUserIntent }`; `behavior` is assignable to `RouterScrollBehavior`
  (checked in the spec) and returns a position, `false`, or a promise while it waits. Also
  exported: `watchContentOf(app, callback)`, `SCROLL_RESTORE_WAIT_MS` (3000).
    - Rules in Р4 order: `ownScroll` → `false`; `savedPosition` → wait for the position; same path
      and hash → `false`; hash → wait for the element (`top` in the document minus its
      `scroll-margin-top`); else `{ top: 0 }`. Rule 3 skips the first navigation (`from` is
      `START_LOCATION`, whose path is `/` too), otherwise a first load of `/` would get `false`.
    - Deviations from the task text, on purpose: (1) the generation counter of `main-scroll.ts` is
      replaced by one pending-wait handle: `cancel()` (and the next `behavior` call) settles the
      old promise with `false` and removes its watcher and timer, same semantics, nothing to
      compare later. (2) `watchContentOf` calls back on every signal (mutation or resize of
      `#app` and its child roots) and does **not** compare a range itself: the position wait
      compares the document range (`scrollHeight - innerHeight`, injectable `scrollRange()`) with
      the saved `top` (+1 px for a fractional position) on each signal, and the fragment wait
      looks for its element on each signal, since an element can replace a skeleton of the same
      height without changing the range.
    - `pointerdown` counts as the scrollbar when `clientX >= documentElement.clientWidth` or
      `clientY >= documentElement.clientHeight`, whatever the target. wheel/touchstart count
      anywhere in the document (no longer only inside `.app-main`).
    - Red first: the spec failed on the missing module; then 35/35 green. Mutation check (14
      mutations of the module: each rule, the START guard, the 1 px fit, the clamp at the limit,
      scroll-margin, cancel in `behavior`, unwatch, clearTimeout, field keys, scrollbar x,
      touchstart, ResizeObserver on `#app`, MutationObserver disconnect, ownScroll): every one
      turned at least one test red.
    - Ported from `src/utils/__tests__/main-scroll.spec.ts` (`it(` → scroll-restore.spec.ts):
      "a new page starts at the top" → "a new page starts at the top"; "Back brings the position
      of that entry back" → "a page tall enough gets the position at once"; "waits for a page
      that loads its data…" → "a page that loads its data gets the position once the content has
      grown"; "stops waiting after the limit, and when another navigation comes" → "after the
      limit the position is the furthest…" + "cancel() … ends the old wait with false" + "a newer
      scrollBehavior call ends the older wait too"; "a restored position wins over the fragment"
      → "Back wins over the fragment"; "the user scrolling stops the wait for the position" →
      the `listenUserIntent` describe; "waits for the content to grow without polling…" and "a
      position reached stops watching the content" → the timer/watcher counts in those tests and
      the "with the restore" describe (real `watchContentOf`, ResizeObserver and
      MutationObserver disconnected after success, limit and cancel); "a newer navigation or the
      user scrolling cancels the wait for a fragment" (`:242`) → same name; `listenUserScroll` ×3
      → `listenUserIntent` describe (wheel/touch, keys incl. textarea and contenteditable,
      pointerdown on the window scrollbar); `watchContentOf` ×4 → `watchContentOf` describe (+
      `#app` itself observed). Not ported here: "an entry with no saved position (a reload)…"
      (reload is the router's `history.state.scroll`, T5/Р4 check), "no container yet…" (no
      container any more), `backForwardTracker` ×3 (→ T5 `scroll-integration.spec.ts`: Back
      redirected, Back cancelling a pending push). T5 completes the full table.
    - `pnpm --filter frontend test -- scroll-restore`: 1 file, 35 passed.
    - `pnpm --filter frontend test`: 134 files, 1926 passed (1891 + 35).
    - `pnpm --filter frontend typecheck` clean; eslint on `src/router/` clean (one
      `no-deprecated` disable for `scrollBehavior` in the spec's real-router test, reason
      given); prettier clean.
- T4 (CSS switch, Р1–Р3, Р8). Files: `src/styles.css`, `src/App.vue`,
  `src/components/AppHeader.vue`, `src/components/ui/UiReadingPage.vue`, `src/views/Login.vue`,
  `src/views/NotificationsView.vue`, `src/views/DashboardView.vue`.
    - `html, body`: only `width: 100%` left (dropped `height: 100dvh`, `overflow: hidden`,
      `overscroll-behavior: none` **and also `position: fixed; inset: 0`**, which the task list did
      not name but which pins the body and would keep the window from scrolling);
      `html { scrollbar-gutter: stable }`. `#app`: `min-height: 100dvh`, no overflow.
      `.app-container`: no overflow, no `min-height: 0`; `--app-header-offset` =
      `var(--header-height)`, `.app-container--no-header` (App.vue, `header === null`: `/`, `/login`)
      sets it to **`0px`, not `0`**: a unitless `0` is invalid in `calc(100dvh - …)`. `.app-main`:
      only `flex: 1`, `data-testid="app-main"` kept. `.app-header`: `position: sticky; top: 0`.
    - **Addition to the task list:** `.app-main--own-scroll` also gets `flex: none`. Without it the
      `flex: 1` of `.app-main` (basis 0%) wins over `height`, and since `#app` has only a
      min-height the container grows to its content: `/support` 1280×800 gave a 2000 px document,
      `scrollY` 1200 after `scrollTo`; `/admin/users` at 375 gave 942 px. With `flex: none` both
      are exactly the viewport.
    - No horizontal overflow seen (`scrollWidth === clientWidth` on `/account`, `/support`,
      `/admin/users`, `/terms`, `/login` at 1280 and 375, chromium and WebKit), so no
      `overflow-x: clip`.
    - `grep -rn "height: 100%" src --include='*.vue'` (incl. `min-height: 100%`), each checked:
      `App.vue:282` `.loader-container` (fixed, of the viewport) — unchanged;
      `AppHeader.vue:154` `.header-content` (of the header's fixed height) — unchanged;
      `AccountAvatarSection.vue:255`, `DashboardView.vue:156` (avatar image in a fixed box),
      `AdminKnowledgeBaseView.vue:384` (progress fill in a 10 px bar) — unchanged;
      `SupportView.vue:251` — inside `ownScroll` (now a definite height) — unchanged;
      `UiReadingPage.vue:31` → `min-height: calc(100dvh - var(--app-header-offset, 0px))` (it has
      its own `--surface-0` background, so a short page still fills the window; `/terms` does not
      scroll: document 800/800 and 667/667); `Login.vue:290` (`.login-page`, `/` and `/login`,
      centred card on `--surface-0`) → the same calc (offset 0 there; did rely on `.app-main`);
      `NotificationsView.vue:172` and `DashboardView.vue:135` `min-height: 100%` removed (no
      background, nothing aligned to the bottom, so it had no visible effect and now would resolve
      to `auto` anyway).
    - Check instead of the manual `pnpm dev` run: a throwaway spec (kept outside the repo,
      scratchpad `t4-window-check.spec.ts`; run as `e2e/mock/query-scroll.spec.ts`, a name in
      `SCROLL_SPECS` that does not exist yet, so it ran in `mock` and `mock-webkit`, then removed),
      viewports 1280×800 and 375×667: `/account` — document 2327/800 (2761/667), wheel in `toPass`
      gives `scrollY > 0`, after `scrollTo` `scrollY` 1527 (2094), the last section in the
      viewport, `.app-header` `boundingBox().y === 0` both times; `/support` (30 messages) and
      `/admin/users` (40 rows) — `scrollTo(0, 100000)` leaves `scrollY === 0`, document height
      equal to the viewport, the support input inside the viewport, `.support-messages` overflows;
      `/terms`, `/login` — document equals the viewport. Result: **20 passed** (10 × 2 engines).
      Firefox not run for this check.
    - Scroll specs after T4, `mock` + `mock-webkit` (local, 1.3 min): **94 passed, 24 failed** —
      the same 12 in each engine: page-scroll ×10 (`/account scrolls to its last section…` ×4 and
      `/account#sessions…` set or read `.app-main` `scrollTop`; the notification-history ×5 —
      "`.app-main` scrolls…", "Back from a notification…", "Back below the first page…" ×3 —
      scroll `.app-main` and the router still restores `.app-main` through `main-scroll.ts`),
      app-header › "Back (Р6) › /dashboard → /notifications → a notification → Back restores the
      position", account-layout › "the link of the current section scrolls to it again". Cause in
      all: `.app-main` is no longer a scroll container while the tests and the router binding
      (`main-scroll.ts`) still use it; T5 switches both to the window. `/support`, `/terms`,
      admin-tables, admin-staff-mfa and the rest stay green.
    - `make check` (alone, from the repo root): exit 0; backend 276 files / 4140 tests, frontend
      134 / 1926, landing 6 / 103, api-playground 129, shared 140 pass / 0 fail;
      `check-cold-start` `/login` 133.4 KB of 133.8 KB.
- `e2e/mock/notifications.spec.ts:176` uses the same single `mouse.wheel(0, 5000)`; it is
  chromium-only (`mock`), so it is left as is.

## Evidence of Completion

—
