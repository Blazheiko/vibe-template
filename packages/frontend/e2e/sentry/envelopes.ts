import { gunzipSync, inflateRawSync, inflateSync } from 'node:zlib'
import type { Page } from '@playwright/test'

/** Everything readable in a Sentry envelope: the text parts, and compressed parts inflated. */
export const readable = (body: Buffer): string => {
    const parts: string[] = [body.toString('latin1')]
    for (let i = 0; i < body.length; i += 1) {
        // A zlib (0x78) or gzip (0x1f 0x8b) stream may start anywhere after an item header.
        if (body[i] !== 0x78 && !(body[i] === 0x1f && body[i + 1] === 0x8b)) continue
        for (const inflate of [inflateSync, gunzipSync, inflateRawSync]) {
            try {
                parts.push(inflate(body.subarray(i)).toString('utf8'))
                break
            } catch {
                // not a stream at this offset
            }
        }
    }
    return parts.join('\n')
}

/** Answers every envelope the SDK sends and keeps its readable text. */
export const collectEnvelopes = async (page: Page): Promise<string[]> => {
    const bodies: string[] = []
    await page.route('**/api/1/envelope/**', async (route) => {
        const body = route.request().postDataBuffer()
        if (body !== null) bodies.push(readable(body))
        await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
    })
    return bodies
}
