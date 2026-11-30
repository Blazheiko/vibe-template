# `src/components/ui/` — shared UI primitives

The building blocks the screens share (feat-285; the rules come from the frontend analysis of
2026-11-28, `docs/frontend-technical-analysis-2026-11-28.md`, section 3).

| Component         | What it is                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UiModal`         | The frame of a modal: backdrop, panel, `role` (`dialog`/`alertdialog`), `aria-modal`, the title as the accessible name, `aria-describedby`, `aria-busy`, the keyboard of `useModalDialog`, sizes `sm`/`md`/`lg`, layers `base`/`top`. |
| `UiConfirmDialog` | A confirmation on `UiModal` (`alertdialog`, the focus on the safe action, `variant`, `busy`).                                                                                                                                         |
| `UiButton`        | A button: `primary`/`secondary`/`danger`/`ghost`, sizes `sm`/`md`/`lg` (`md`), `type="button"` unless `submit`, `loading` (disabled, `aria-busy`), a visible focus; attributes and listeners pass through.                            |
| `UiField`         | A labelled field: the control in the slot gets `describedBy` and `invalid`; the error is an alert with a generated or given id.                                                                                                       |
| `UiIcon`          | The one icon set (feat-295, Р7): inline stroke SVGs on a 24px grid, `currentColor`; `name`, `size`, `label` (a meaningful icon's name, decorative without it).                                                                        |
| `UiPageHeader`    | The head of a page (feat-296, Р5): its one `h1` (`title`), `subtitle` (or slot), slots `leading` (an avatar) and `actions`.                                                                                                           |
| `UiCard`          | A card (feat-296): `--surface-1`, a thin border, slots `icon`, `title`, `aside`, default, `footer`; `interactive` with a `.ui-card__link` in the title makes the whole card that link.                                                |
| `UiSkeleton`      | A loading placeholder (feat-300): `shape` `line`/`block`/`circle`, `width`, `height`; decorative, the region holding it has `role="status"`, `aria-busy` and a `.visually-hidden` text; no shimmer under reduced motion.              |
| `UiEmptyState`    | An empty list or page (feat-300): `title` (an `h2`, or `h3` with `headingLevel`), `description`, slots `icon` (a round tile on `--accent-light`) and `actions`.                                                                       |

## Rules

1. **No domain.** A primitive imports no store, no API module and no backend type (`shared/*`);
   data comes in through props and goes out through events. ESLint enforces it
   (`no-restricted-imports` for `src/components/ui/**`).
2. **Tokens, not colours.** Styles use the CSS variables of `styles.css` (`--surface-*`,
   `--text-*`, `--accent-*`, `--on-accent`, `--focus-ring`, `--border-color`, `--radius-*`,
   `--z-modal`, `--z-modal-top`), so every colour theme and dark mode work without changes here.
   Sizes come from the scale (feat-297, Р9): `--space-*` and `--font-size-*` are in `rem`, so the
   user's font size scales them; `--radius-card`/`-control`/`-badge`; `--duration-fast`/`-base`
   with `--ease-standard`, zero under `prefers-reduced-motion`.
3. **Accessible by default.** A dialog is named by its title (`aria-labelledby`), traps the focus,
   closes on Escape and gives the focus back; a button is `type="button"` unless it submits.
4. **Mounted while shown.** A modal is rendered with `v-if`; it closes by emitting `close`, and the
   parent removes it. `dismissible: false` or `busy` keeps Escape and the backdrop from closing it.
5. **Grown by need.** A primitive is added when a screen needs it, not ahead of its first user.
   `UiButton` and `UiField` came with the split of `UserAccount.vue` (feat-286), `UiIcon` with the
   header (feat-295), `UiPageHeader` and `UiCard` with the dashboard (feat-296), `UiSkeleton` and
   `UiEmptyState` with support and notifications (feat-300); the plan's
   `UiInput` and `UiBadge` wait for a screen that needs them.

## Using `UiModal`

```vue
<UiModal v-if="open" :title="t('…')" size="sm" @close="open = false">
    <p>…</p>
    <template #footer>
        <button type="button" @click="open = false">{{ t('common.cancel') }}</button>
    </template>
</UiModal>
```

When the title belongs in the content (a heading of its own level, a header with more controls),
give an empty `#header` and use the `titleId` the default slot receives:

```vue
<UiModal v-if="open" title="User Details" size="lg" @close="close">
    <template #header />
    <template #default="{ titleId }">
        <h2 :id="titleId">User Details</h2>
        …
    </template>
</UiModal>
```

Not on `UiModal` yet: `AuthModalShell` (the sign-in and register modals stay mounted and are shown
by a class, with a look of their own, and the auth e2e specs find them by that structure: a move
is a feature of its own). The decision is in the `feat-285` evidence of `feature_list.json`.
