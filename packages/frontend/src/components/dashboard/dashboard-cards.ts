import type { UiIconName } from '@/components/ui/UiIcon.vue'
// @module-imports
import { supportModuleDashboardCards } from '@/modules/support'

/** A card a module adds to the dashboard: a link to its page, with an icon, title and text. */
export interface ModuleDashboardCard {
    /** The card's test id is `dashboard-card-<id>`. */
    readonly id: string
    readonly to: string
    readonly icon: UiIconName
    /** Keys of the module's messages. */
    readonly title: string
    readonly text: string
}

/**
 * The cards of the modules, after the notifications card and before the admin card
 * (DashboardView.vue); a module adds its own at the slot (the support chat of `support`).
 */
export const MODULE_DASHBOARD_CARDS: readonly ModuleDashboardCard[] = [
    // @module-slot dashboard-cards
    ...supportModuleDashboardCards,
]
