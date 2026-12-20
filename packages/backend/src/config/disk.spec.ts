import { describe, expect, it } from 'vitest'

import { readDiskConfig } from './disk.js'
import { readTurnConfig } from './turn.js'

describe('readDiskConfig (S3)', () => {
    it('is off without an error when nothing is set, endpoint and region aside', () => {
        const config = readDiskConfig({
            S3_ENDPOINT: 'http://127.0.0.1:8333',
            S3_REGION: 'us-east-1',
            S3_BUCKET: '',
        })
        expect(config.s3Bucket).toBeUndefined()
        expect(config.configError).toBeNull()
    })

    it('reads a complete storage', () => {
        const config = readDiskConfig({
            S3_BUCKET: 'b',
            S3_ACCESS_KEY_ID: 'k',
            S3_SECRET_ACCESS_KEY: 's',
        })
        expect(config.s3Bucket).toBe('b')
        expect(config.configError).toBeNull()
    })

    it('reports a bucket without its keys', () => {
        expect(readDiskConfig({ S3_BUCKET: 'b' }).configError).toBe(
            'S3 storage is partly configured: S3_BUCKET is set, missing S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY (set them, or clear S3_BUCKET to turn S3 storage off)',
        )
    })

    it('takes an empty prefix as the default', () => {
        expect(readDiskConfig({ S3_DYNAMIC_DATA_PREFIX: '' }).s3DynamicDataPrefix).toBeUndefined()
    })
})

describe('readTurnConfig', () => {
    it('is off without an error when neither is set', () => {
        expect(readTurnConfig({ TURN_SECRET: '', TURN_HOST: '' })).toMatchObject({
            secret: '',
            configError: null,
        })
    })

    it('reports a host without its secret', () => {
        expect(readTurnConfig({ TURN_HOST: 'turn.example.com' }).configError).toMatch(
            /^TURN is partly configured: TURN_HOST is set, missing TURN_SECRET/,
        )
    })
})
