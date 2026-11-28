export type AppType = 'web' | 'pwa'

/** feat-284: false where there is no matchMedia (a test DOM). */
const displayMode = (mode: string): boolean =>
    typeof window.matchMedia === 'function' && window.matchMedia(`(display-mode: ${mode})`).matches

export function isPwaMode(): boolean {
    const isStandalone = displayMode('standalone')
    const isIOSStandalone =
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    const isMinimalUi = displayMode('minimal-ui')

    return isStandalone || isIOSStandalone || isMinimalUi
}

export function getCurrentAppType(): AppType {
    return isPwaMode() ? 'pwa' : 'web'
}
