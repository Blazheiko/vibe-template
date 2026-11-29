# `src/components/ui/` — shared UI primitives

The building blocks the screens share (feat-285; the rules come from the frontend analysis of
2026-11-28, `docs/frontend-technical-analysis-2026-11-28.md`, section 3).

| Component         | What it is                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UiModal`         | The frame of a modal: backdrop, panel, `role` (`dialog`/`alertdialog`), `aria-modal`, the title as the accessible name, `aria-describedby`, `aria-busy`, the keyboard of `useModalDialog`, sizes `sm`/`md`/`lg`, layers `base`/`top`. |
| `UiConfirmDialog` | A confirmation on `UiModal` (`alertdialog`, the focus on the safe action, `variant`, `busy`).                                                                                                                                         |

## Rules

1. **No domain.** A primitive imports no store, no API module and no backend type (`shared/*`);
   data comes in through props and goes out through events. ESLint enforces it
   (`no-restricted-imports` for `src/components/ui/**`).
2. **Tokens, not colours.** Styles use the CSS variables of `styles.css` (`--bg-*`, `--text-*`,
   `--accent-*`, `--border-color`, `--radius-*`, `--z-modal`, `--z-modal-top`), so every colour
   theme and dark mode work without changes here.
3. **Accessible by default.** A dialog is named by its title (`aria-labelledby`), traps the focus,
   closes on Escape and gives the focus back; a button is `type="button"` unless it submits.
4. **Mounted while shown.** A modal is rendered with `v-if`; it closes by emitting `close`, and the
   parent removes it. `dismissible: false` or `busy` keeps Escape and the backdrop from closing it.
5. **Grown by need.** A primitive is added when a screen needs it (the plan's `UiButton`,
   `UiField`, `UiInput`, `UiBadge` come with the split of `UserAccount.vue`, feat-286), not ahead
   of its first user.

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
by a class, with a look of their own); see `feature-state/feat-285/progress.md`.
