/**
 * The item at `index` of a list a test has just produced (mock calls, found elements, sent
 * frames), or a failure that names what was missing (feat-319). With noUncheckedIndexedAccess a
 * lookup is `T | undefined`; this keeps the test's own assertion as the check instead of a
 * TypeError on `undefined`.
 */
export function at<T>(items: ArrayLike<T>, index: number, what = 'item'): T {
    const item = items[index]
    if (item === undefined) {
        throw new Error(`expected ${what} #${index}, got ${items.length} item(s)`)
    }
    return item
}
