// @vitest-environment node
// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PRODUCT, type ProductInfo } from 'shared/product'
import { DEFAULT_COLOR_THEME } from 'shared/enums'

import { readPalettes } from '../../vite.palette'
import { productManifest, productRobots, renderProductHtml } from '../../vite.product'

// feat-191: index.html, manifest.json and robots.txt take the product name from shared/product.
const indexHtml = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')

const OTHER: ProductInfo = {
    name: 'Acme <Notes> & "Co"',
    shortName: 'Acme',
    logoText: 'ACME',
    tagline: 'Notes for teams',
    description: 'Shared notes </script> for teams.',
    siteUrl: 'https://notes.acme.test/',
    supportEmail: 'help@acme.test',
}

describe('renderProductHtml', () => {
    it('leaves no placeholder and no name of the template in index.html', () => {
        const html = renderProductHtml(indexHtml, OTHER)
        expect(html).not.toMatch(/%PRODUCT_/)
        expect(html).not.toMatch(/vibe/i)
        expect(html).toContain(
            '<title>Acme &lt;Notes&gt; &amp; &quot;Co&quot; — Notes for teams</title>',
        )
        expect(html).toContain('<link rel="canonical" href="https://notes.acme.test/" />')
    })

    it('writes the JSON-LD as JSON that cannot close its script element', () => {
        const html = renderProductHtml(indexHtml, OTHER)
        const block =
            /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''
        expect(block).not.toContain('<')
        expect(JSON.parse(block)).toMatchObject({
            name: OTHER.name,
            url: OTHER.siteUrl,
            description: OTHER.description,
        })
    })

    it('fails on a placeholder it does not know', () => {
        expect(() => renderProductHtml('<p>%PRODUCT_NAMES%</p>')).toThrow('%PRODUCT_NAMES%')
    })

    it('uses shared/product by default', () => {
        expect(renderProductHtml(indexHtml)).toContain(
            `<title>${PRODUCT.name} — ${PRODUCT.tagline}`,
        )
    })
})

describe('generated public files', () => {
    it('manifest.json names the product', () => {
        const manifest: unknown = JSON.parse(productManifest(OTHER))
        expect(manifest).toMatchObject({
            name: OTHER.name,
            short_name: OTHER.shortName,
            description: OTHER.description,
        })
    })

    it('robots.txt points at the sitemap of the site', () => {
        expect(productRobots(OTHER)).toContain('Sitemap: https://notes.acme.test/sitemap.xml\n')
    })

    it('the short name fits under a home-screen icon', () => {
        expect(PRODUCT.shortName.length).toBeLessThanOrEqual(12)
    })
})

// feat-294 (Р3): the colours a browser reads before any CSS come from the default palette of
// styles.css. The expected values are read from styles.css, not written here.
describe('the default palette in index.html and manifest.json', () => {
    const palette = readPalettes().light[DEFAULT_COLOR_THEME]
    const html = renderProductHtml(indexHtml)
    const meta = (name: string): string[] =>
        [...html.matchAll(new RegExp(`<meta name="${name}" content="([^"]+)"([^>]*)>`, 'g'))].map(
            (match) => `${match[1]!.toLowerCase()}${match[2]!.includes('dark') ? ' dark' : ''}`,
        )

    it('the default is ocean', () => {
        expect(DEFAULT_COLOR_THEME).toBe('ocean')
    })

    it('<html> carries data-theme of the default palette', () => {
        expect(html).toMatch(/<html lang="en" data-theme="ocean">/)
    })

    it('theme-color and TileColor are its --accent-color; the dark theme-color its --accent-hover', () => {
        expect(meta('theme-color')).toEqual([
            palette['--accent-color'],
            `${palette['--accent-hover']} dark`,
        ])
        expect(meta('msapplication-TileColor')).toEqual([palette['--accent-color']])
    })

    it('manifest.json: theme_color is its --accent-color, background_color its --bg-primary', () => {
        const manifest = JSON.parse(productManifest()) as Record<string, string>
        expect(manifest.theme_color!.toLowerCase()).toBe(palette['--accent-color'])
        expect(manifest.background_color!.toLowerCase()).toBe(palette['--bg-primary'])
    })

    it('index.html itself writes no colour of a palette', () => {
        expect(indexHtml).not.toMatch(/#[0-9a-f]{6}/i)
    })
})
