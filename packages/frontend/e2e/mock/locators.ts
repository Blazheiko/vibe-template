import type { Locator, Page } from '@playwright/test'

// The parts of the app several specs look for, by role, name or a stable test id rather than by
// a class of the markup. A CSS selector stays where the structure is what a spec checks (the
// fragment id an address scrolls to, a probe of a layout rule).

/** The header of the app, on every page that has it. */
export const appHeader = (page: Page): Locator => page.getByTestId('app-header')

/**
 * A section of the account page by its title: a `<section>` labelled by its heading, so a region
 * of that name. The id of the section (`#sessions`) is the address fragment, not the lookup.
 */
export const accountSection = (page: Page, title: string): Locator =>
    page.getByRole('region', { name: title, exact: true })
