// Production bundles must not print to the browser console: logs can carry
// tokens and user data. Rolldown treats these calls as side-effect free and its
// tree-shaking removes them from the bundle; the dev server does not bundle, so
// dev keeps its logs. console.warn / console.error stay: they signal failures.
export const STRIPPED_CONSOLE_CALLS = [
    'console.log',
    'console.info',
    'console.debug',
    'console.trace',
] as const

/** `build.rolldownOptions.treeshake` of every production bundle (the app and the service worker). */
export const stripConsoleLogs = {
    manualPureFunctions: STRIPPED_CONSOLE_CALLS,
}
