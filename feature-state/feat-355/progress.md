# feat-355 progress

Release PR #1143 (dev → main) is red on two e2e leftovers of feat-350. Branch
`fix/feat-355-e2e-after-window-scroll` from `origin/dev` @ `02cf5d58`, registry #1144.

## Current state

In progress: the fix is in; waiting for `ci.yml` on the branch.

- `e2e/mock/reading-pages.spec.ts`: the heading centre is measured against
  `document.documentElement.clientWidth / 2`, not a fixed 640. `html` has
  `scrollbar-gutter: stable` (feat-350 T4); on the Linux runner the classic scrollbar takes its
  room from the 1280px viewport, so the column is centred in a narrower layout. macOS overlay
  scrollbars hid it locally. CI #1143: 8 failures, received 5 > 1.
- `e2e-live/staff-mfa.spec.ts`, `e2e-live/staff-passkey-mode.spec.ts`: expect
  `/account?reason=mfa_session_required#security`, the target feat-350 T6 gave `staffMfaTarget`.
  CI #1143 received exactly that URL.

## Evidence of Completion

- Local: `CI=1 playwright test --project=mock e2e/mock/reading-pages.spec.ts` 9 passed (macOS).
