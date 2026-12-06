import type { AccountSectionId } from './account-sections'

// feat-350: the height of each account section when the page was last left, for as long as the
// app runs (not stored: a reload starts without it). Back to `/account` mounts the sections
// again and they load their data again; a busy section keeps this height meanwhile
// (AccountSection.vue), so the content above the restored position does not change height when
// the data comes. Kept only for the width it was measured at: another width lays the section out
// differently. A section whose data changed in between still moves by the difference.

interface Measured {
    width: number
    height: number
}

const heights = new Map<AccountSectionId, Measured>()

/** Remembers the height of a section that shows its data, at its current width. */
export function rememberHeight(id: AccountSectionId, width: number, height: number): void {
    if (height <= 0) return
    heights.set(id, { width: Math.round(width), height: Math.round(height) })
}

/** The remembered height of the section at this width, or `null`. */
export function recallHeight(id: AccountSectionId, width: number): number | null {
    const measured = heights.get(id)
    return measured?.width === Math.round(width) ? measured.height : null
}

/** Tests only: forgets every height. */
export function forgetHeights(): void {
    heights.clear()
}
