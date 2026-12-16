# `src/components/ui/` — shared UI primitives

The building blocks the screens share, and the rules they follow.

| Component         | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UiModal`         | The frame of a modal: backdrop, panel, `role` (`dialog`/`alertdialog`), `aria-modal`, the title as the accessible name, `aria-describedby`, `aria-busy`, the keyboard of `useModalDialog`, sizes `sm`/`md`/`lg`, layers `base`/`top`; rendered into `<body>` (`Teleport`), locks the scroll of the page behind it.                                                                                                                                                                                                                                                                                             |
| `UiConfirmDialog` | A confirmation on `UiModal` (`alertdialog`, the focus on the safe action, `variant`, `busy`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `UiButton`        | A button: `primary`/`secondary`/`danger`/`ghost`, sizes `sm`/`md`/`lg` (`md`), `type="button"` unless `submit`, `loading` (disabled, `aria-busy`), a visible focus; attributes and listeners pass through.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `UiField`         | A labelled field: the control in the slot gets `describedBy` and `invalid`; the error is an alert with a generated or given id.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `UiIcon`          | The one icon set: inline stroke SVGs on a 24px grid, `currentColor`; `name`, `size`, `label` (a meaningful icon's name, decorative without it).                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `UiPageHeader`    | The head of a page: its one `h1` (`title`), `subtitle` (or slot), slots `leading` (an avatar) and `actions`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `UiCard`          | A card: `--surface-1`, a thin border, slots `icon`, `title`, `aside`, default, `footer`; `interactive` with a `.ui-card__link` in the title makes the whole card that link.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `UiInput`         | A text field: the `<input>` itself, `v-model` (string), `type` (`text`/`email`/`password`/`search`/`tel`/`url`), `invalid`; a neutral surface, the accent focus.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `UiSelect`        | A select drawn as `UiInput`: options in the slot, `v-model` (string), `invalid`; `class`/`style` on the frame, the rest on the `<select>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `UiBadge`         | A status label: `tone` `neutral`/`accent`/`success`/`warning`/`danger`; text `--text-primary`, the tone a tinted background and a dot.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `UiSkeleton`      | A loading placeholder: `shape` `line`/`block`/`circle`, `width`, `height`; decorative, the region holding it has `role="status"`, `aria-busy` and a `.visually-hidden` text; no shimmer under reduced motion.                                                                                                                                                                                                                                                                                                                                                                                                  |
| `UiEmptyState`    | An empty list or page: `title` (an `h2`, or `h3` with `headingLevel`), `description`, slots `icon` (a round tile on `--accent-light`) and `actions`.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `UiDataTable`     | A table card that only shows rows: `columns` (`key`, `label`, `class` of the cells, `hideLabel`), `rows`, `rowKey`; `loading` (skeleton rows, `aria-busy`, a `role="status"` text), an empty state (`emptyTitle` or slot `empty`), `hasMore` / `loadingMore` with `loadMore`, `clickable` rows (focus, Enter, `rowClick`); slots `cell-<key>`, `row` (the whole `<tr>`, for rows with details) and `footer`; `testId` gives `<id>-loading` / `-empty` / `-load-more`. In a flex column it fills the height left and scrolls its rows under a sticky header. No sorting, filtering, requests, URL or selection. |
| `UiReadingPage`   | The frame of a legal or service page: `<main>`, one centred column of at most 720px, `UiPageHeader` from `title`/`subtitle`, the text (default slot) set for long reading, slot `actions` under it; at least the height of the window under the header (`--app-header-offset`).                                                                                                                                                                                                                                                                                                                                |

## Rules

1. **No domain.** A primitive imports no store, no API module and no backend type (`shared/*`);
   data comes in through props and goes out through events. ESLint enforces it
   (`no-restricted-imports` for `src/components/ui/**`).
2. **Tokens, not colours.** Styles use the CSS variables of `styles.css` (`--surface-*`,
   `--text-*`, `--accent-*`, `--on-accent`, `--focus-ring`, `--border-color`, `--radius-*`,
   `--z-modal`, `--z-modal-top`), so every colour theme and dark mode work without changes here.
   Sizes come from the scale: `--space-*` and `--font-size-*` are in `rem`, so the
   user's font size scales them; `--radius-card`/`-control`/`-badge`; `--duration-fast`/`-base`
   with `--ease-standard`, zero under `prefers-reduced-motion`.
3. **Accessible by default.** A dialog is named by its title (`aria-labelledby`), traps the focus,
   closes on Escape and gives the focus back; a button is `type="button"` unless it submits.
4. **Mounted while shown.** A modal is rendered with `v-if`; it closes by emitting `close`, and the
   parent removes it. `dismissible: false` or `busy` keeps Escape and the backdrop from closing it.
   It renders its overlay into `<body>` (`<Teleport to="body">`), so no container of the page is its
   ancestor, and `useModalDialog` sets `overflow: hidden` on `<html>` while any dialog is open:
   the page behind does not scroll and keeps its position. A dialog over a dialog,
   or one replacing another, keeps the lock.
5. **Grown by need.** A primitive is added when a screen needs it, not ahead of its first user.
   `UiButton` and `UiField` came with the split of `UserAccount.vue`, `UiIcon` with the header,
   `UiPageHeader` and `UiCard` with the dashboard, `UiInput`, `UiSelect` and `UiBadge` with the
   account page, `UiSkeleton` and `UiEmptyState` with support and notifications, `UiReadingPage`
   with the legal and service pages, `UiDataTable` with the admin lists.

## Using `UiInput` and `UiSelect`

Inside `UiField`, pass the slot's `describedBy` and `invalid` on. Every other attribute
(`name`, `autocomplete`, `placeholder`, `maxlength`, `data-testid`, `id`) and listener
(`@input`, `@change`) reaches the native control, so tests and password managers see the same
`<input name="…">` / `<select name="…">` as before.

```vue
<UiField :label="t('…')" :error="nameError">
    <template #default="{ describedBy, invalid }">
        <UiInput v-model="name" name="name" :invalid="invalid" :aria-describedby="describedBy" />
    </template>
</UiField>
<UiField :label="t('…')">
    <UiSelect v-model="locale" name="locale" @change="markEdited">
        <option value="">…</option>
    </UiSelect>
</UiField>
```

Their look lives in `ui-control.css` (`.ui-input`), shared by both. A checkbox, a radio or a
range stays a native `<input>`, styled with `accent-color`.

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
is a feature of its own). It does share the look: a `--surface-1` panel without a divider under the
title, `UiInput` fields, and one button hierarchy in `assets/auth-forms.css` (filled
`.auth-button`, outlined `.auth-button.secondary`, neutral social buttons).
