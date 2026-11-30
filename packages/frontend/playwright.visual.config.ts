import { defineConfig, devices } from '@playwright/test'

/**
 * feat-282 (T22): a local before/after look at the key screens while CSS is cleaned up. Not part
 * of `test:e2e` or CI: pixels differ between machines (fonts, macOS vs Linux), and later UI work
 * changes them on purpose. Take the baselines on the base commit (`--update-snapshots`), then
 * compare on the same machine after each change. Inter is self-hosted (feat-302), so the
 * screenshots use the same font files on every run. The screenshots are git-ignored.
 */
const PORT = 4176
const ORIGIN = `http://localhost:${String(PORT)}`

export default defineConfig({
    testDir: './e2e-visual',
    snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',
    timeout: 30 * 1000,
    workers: 1,
    reporter: 'list',
    outputDir: 'test-results/visual',
    expect: { toHaveScreenshot: { animations: 'disabled', maxDiffPixelRatio: 0 } },
    use: { ...devices['Desktop Chrome'], baseURL: ORIGIN },
    webServer: {
        command:
            'pnpm exec vite build --outDir dist-e2e-visual --emptyOutDir && ' +
            `pnpm exec vite preview --outDir dist-e2e-visual --port ${String(PORT)} --strictPort`,
        port: PORT,
        env: { VITE_BASE_URL: ORIGIN, VITE_SENTRY_ENABLED: 'false' },
        reuseExistingServer: false,
        timeout: 180 * 1000,
    },
})
