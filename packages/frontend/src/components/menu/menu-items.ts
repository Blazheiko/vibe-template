// The items and icons of the app menu (MenuButton) as data. The icons are the menu's own
// filled 24×24 paths (`fill="currentColor"`), not the stroked UiIcon set: moving them to UiIcon
// would change how the menu looks.

import type { Component, Ref, VNode } from 'vue'
import type en from '@/locales/en'
// @module-imports
import { supportModuleLegalItems, supportModuleNavigationItems } from '@/modules/support'
import { usePwaMenuAction } from '@/composables/usePwaInstallButton'

export type MenuGroupName = 'navigation' | 'account' | 'legal'

/** A key of the menu's messages: a misspelt label does not compile. */
export type MenuLabelKey = `menu.${Extract<keyof (typeof en)['menu'], string>}`

/** A menu item that opens a page. */
export interface MenuLink {
    readonly labelKey: MenuLabelKey
    /** A page of the app; menu-items.spec.ts checks that a route has it. */
    readonly path: string
    /** The `d` of the item's 20×20 icon. */
    readonly icon: string
}

/** The icons of the group headers (18×18). */
export const GROUP_ICONS: Readonly<Record<MenuGroupName, string>> = {
    navigation:
        'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z',
    account:
        'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
    legal: 'M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 4l6 2.67V11c0 3.93-2.63 7.63-6 8.93-3.37-1.3-6-5-6-8.93V7.67L12 5zm-1 4v2H9v2h2v2h2v-2h2v-2h-2V9h-2z',
}

/** The icons of the items that are not plain page links. */
export const ITEM_ICONS = {
    myAccount: GROUP_ICONS.account,
    /** The moon: shown in dark Mode, on the item that switches to light. */
    moon: 'M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 0 1-4.4 2.26 5.403 5.403 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z',
    /** The sun: shown in light Mode, on the item that switches to dark. */
    sun: 'M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2c.55 0 1-.45 1-1s-.45-1-1-1H2c-.55 0-1 .45-1 1s.45 1 1 1zm18 0h2c.55 0 1-.45 1-1s-.45-1-1-1h-2c-.55 0-1 .45-1 1s.45 1 1 1zM11 2v2c0 .55.45 1 1 1s1-.45 1-1V2c0-.55-.45-1-1-1s-1 .45-1 1zm0 18v2c0 .55.45 1 1 1s1-.45 1-1v-2c0-.55-.45-1-1-1s-1 .45-1 1zM5.99 4.58c-.39-.39-1.03-.39-1.41 0-.39.39-.39 1.03 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0s.39-1.03 0-1.41L5.99 4.58zm12.37 12.37c-.39-.39-1.03-.39-1.41 0-.39.39-.39 1.03 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0 .39-.39.39-1.03 0-1.41l-1.06-1.06zm1.06-10.96c.39-.39.39-1.03 0-1.41-.39-.39-1.03-.39-1.41 0l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06zM7.05 18.36c.39-.39.39-1.03 0-1.41-.39-.39-1.03-.39-1.41 0l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06z',
    logout: 'M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z',
} as const

/**
 * The Navigation group after the Dashboard item, which MenuButton renders itself. A module adds its
 * items at the `menu-navigation` and `menu-legal` slots.
 */
export const NAVIGATION_ITEMS: readonly MenuLink[] = [
    // @module-slot menu-navigation
    ...supportModuleNavigationItems,
    {
        labelKey: 'menu.about',
        path: '/about',
        icon: 'M11 17h2v-6h-2v6Zm1-14a9 9 0 1 0 9 9 9.01 9.01 0 0 0-9-9Zm0 16a7 7 0 1 1 7-7 7.01 7.01 0 0 1-7 7Zm-1-10h2V7h-2v2Z',
    },
]

/** The Legal group. Support is here too, with its own icon (the duplicate is kept on purpose). */
export const LEGAL_ITEMS: readonly MenuLink[] = [
    // @module-slot menu-legal
    ...supportModuleLegalItems,
    {
        labelKey: 'menu.aiPolicy',
        path: '/ai-policy',
        icon: 'M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 0 1 7 7h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1H2a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1h1a7 7 0 0 1 7-7h1V5.73A2 2 0 0 1 10 4a2 2 0 0 1 2-2zm-2 9a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm4 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
    },
    {
        labelKey: 'menu.privacyPolicy',
        path: '/privacy-policy',
        icon: GROUP_ICONS.legal,
    },
    {
        labelKey: 'menu.terms',
        path: '/terms',
        icon: 'M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z',
    },
    {
        labelKey: 'menu.cookies',
        path: '/cookies',
        icon: 'M21.95 10.99c-1.19.03-2.26-.79-2.38-1.97-.09-.88.37-1.67 1.08-2.1-.63-1.07-1.48-1.99-2.49-2.72-.56.81-1.61 1.24-2.67.91-1.14-.36-1.81-1.51-1.6-2.67-1.09-.16-2.2-.13-3.27.09.16 1.16-.51 2.31-1.65 2.67-1.06.33-2.11-.1-2.67-.91C5.3 5.52 4.45 6.44 3.82 7.51c.71.43 1.17 1.22 1.08 2.1-.12 1.18-1.19 2-2.38 1.97-.06.45-.09.9-.09 1.36 0 .48.03.94.09 1.39 1.19-.03 2.26.79 2.38 1.97.09.88-.37 1.67-1.08 2.1.63 1.07 1.48 1.99 2.49 2.72.56-.81 1.61-1.24 2.67-.91 1.14.36 1.81 1.51 1.6 2.67 1.08.16 2.2.13 3.27-.09-.16-1.16.51-2.31 1.65-2.67 1.06-.33 2.11.1 2.67.91 1.01-.73 1.86-1.65 2.49-2.72-.71-.43-1.17-1.22-1.08-2.1.12-1.18 1.19-2 2.38-1.97.06-.45.09-.91.09-1.39 0-.46-.03-.91-.09-1.36zM12 15.5c-1.93 0-3.5-1.57-3.5-3.5s1.57-3.5 3.5-3.5 3.5 1.57 3.5 3.5-1.57 3.5-3.5 3.5z',
    },
]

/** What the menu gives the action of a module. */
export interface MenuActionHost {
    /** Closes the menu: an action runs from a closed menu. */
    readonly close: () => void
    /** Puts the focus on the menu button, where a dialog of the action gives it back. */
    readonly focusMenuButton: () => void
}

/** An action a module adds at the top of the menu (the install item of `pwa`). */
export interface MenuAction {
    readonly id: string
    /** The item shows while this is true. */
    readonly available: Readonly<Ref<boolean>>
    /** The item: one `.menu-item` element at its root, so the menu's styles reach it. */
    readonly item: Component
    readonly run: () => void
    /** What the action shows over the page while it needs it (a teleported dialog). */
    readonly overlay: Readonly<Ref<VNode | null>>
}

/** Called once in the setup of the menu: the action of a module for that menu. */
export type ModuleMenuAction = (host: MenuActionHost) => MenuAction

/** The actions at the top of the menu, before the groups; a module adds its own at the slot. */
export const MENU_ACTIONS: readonly ModuleMenuAction[] = [
    // @module-slot menu-actions
    usePwaMenuAction,
]
