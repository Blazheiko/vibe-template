# feat-354 progress

The three feature cards on the sign-in page carried leftover icons (translate on Support, feedback
on Account, a pin with a bolt from the old Voice card on Notifications). The user chose option B:
new icons drawn for the cards in the one icon set, `UiIcon`. Branch
`feat/feat-354-login-feature-icons` from `origin/dev` @ `5e26dde9`, registry #1140.

## Current state

Done; ready for review.

- `UiIcon.vue`: three new icons on the 24px stroke grid (1.75px, round caps and joins):
  `headset` (Support), `user-cog` (a user with a gear, Account: profile, security, preferences),
  `smartphone-notification` (a phone with a badge, Notifications: push and PWA on devices).
  Checked by eye at 24, 48 and 96 px before use.
- `Login.vue`: the cards render `<UiIcon name="…" />` instead of inline filled Material paths.
- Locale keys `login.featureVoice*` renamed `login.featureNotifications*` in en, uk and pl (the
  card has been Notifications for a while; the old name came from the Voice card).
- Tests: `Login.spec.ts` pins each card's title to its icon; `UiIcon.spec.ts` already checks that
  every icon of the set draws.

## Evidence of Completion

- `./init.sh` on the baseline exit 0 (`/login` 135.8 KB uk).
- `make check` exit 0 after the change: backend 279 files / 4171 tests, frontend 141 / 2017,
  api-playground 12 / 129, landing 6 / 103, shared 168, documentation 26, scripts 140; cold start
  `/login` 136.4 KB (uk), budget 136.7 KB (+0.6 KB: the shared `UiIcon` chunk now loads on
  `/login`, minus the three inline paths).
- `CI=1 playwright test --project=mock`: 274 passed, 1 failed: `install-app-firefox.spec.ts`,
  which launches Firefox, and Firefox cannot start on this machine, as in feat-351/352/353.
- Manual: the sign-in card in Chromium on the mock build at 1280×900 (light) shows the headset,
  the user with a gear and the phone with a badge in the accent tiles; at 390 px the feature list
  is hidden, as before.
