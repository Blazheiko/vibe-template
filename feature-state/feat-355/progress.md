# feat-355 progress

Release PR #1143 (dev → main) is red on two e2e leftovers of feat-350. Branch
`fix/feat-355-e2e-after-window-scroll` from `origin/dev` @ `02cf5d58`, registry #1144.

## Current state

Done; ready for review.

- `e2e/mock/reading-pages.spec.ts`: the heading centre is measured against
  `document.body.clientWidth / 2`, not a fixed 640. `html` has `scrollbar-gutter: stable`
  (feat-350 T4); on Linux Chromium that keeps 10px for the classic scrollbar even when the page
  does not scroll, so body is 1270px and the column is centred at 635. `html`'s own
  `clientWidth` still says 1280 then (a first try with it failed the same way, CI run
  47690908358). macOS overlay scrollbars reserve nothing, which hid it locally. CI #1143:
  8 failures, received 5 > 1.
- `e2e-live/staff-mfa.spec.ts`, `e2e-live/staff-passkey-mode.spec.ts`: expect
  `/account?reason=mfa_session_required#security`, the target feat-350 T6 gave `staffMfaTarget`.
  CI #1143 received exactly that URL.

## Evidence of Completion

- Local: `CI=1 playwright test --project=mock e2e/mock/reading-pages.spec.ts` 9 passed (macOS).
- Linux: the same spec in `mcr.microsoft.com/playwright:v1.64.1-noble` (Docker) against
  `dist-e2e-mock`: 8 failed with the old check, 9 passed with `body.clientWidth`; a probe showed
  html 1270px wide with `clientWidth` 1280, body 1270, the column at x 275, width 720.
- `ci.yml` on the branch, first try (html clientWidth): run 47690908358, `e2e-live` green (the
  #security fix), `e2e` red only on reading-pages.
- `ci.yml` on the branch with the fix: run
  https://github.com/Blazheiko/vibe-template/actions/runs/47692051244 green: `quality`,
  `e2e` (448 passed, 4 flaky in mock-webkit that pass on retry: admin-tables, app-header x2,
  page-scroll), `e2e-live` (all live suites, staff-mfa and staff-passkey-mode included).
