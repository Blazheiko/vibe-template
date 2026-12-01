/**
 * The browser floor of every frontend build: the app (vite.config.ts), the service worker
 * (vite.sw.config.ts) and /theme-boot.js (vite.theme-boot.ts), feat-307.
 *
 * Vite 7 changed the default to 'baseline-widely-available' (chrome107/safari16). Keep the
 * Vite 6 floor until a supported-browser list is agreed.
 */
export const BROWSER_TARGETS = ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14']
