import { env } from 'node:process'

import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts). The storage is on
// when the bucket and both keys are set, off when none is (uploads then fail at the call); a
// partly filled set is a config error. The endpoint and the region have defaults (AWS,
// us-east-1), so they do not switch it on.
export const DISK_ENV_SPEC = declareEnv({
    S3_ENDPOINT: 'default',
    S3_REGION: 'default',
    S3_BUCKET: 'disable',
    S3_ACCESS_KEY_ID: 'disable',
    S3_SECRET_ACCESS_KEY: 'disable',
    S3_PREFIX: 'default',
    S3_STATIC_DATA_PREFIX: 'default',
    S3_DYNAMIC_DATA_PREFIX: 'default',
})

export interface DiskConfig {
    s3Region: string | undefined
    s3AccessKeyId: string | undefined
    s3SecretAccessKey: string | undefined
    s3Endpoint: string | undefined
    s3Bucket: string | undefined
    s3Prefix: string | undefined
    s3StaticDataPrefix: string | undefined
    s3DynamicDataPrefix: string | undefined
    /** A partly configured storage, or `null`; `validateRuntimeConfig` reports it. */
    configError: string | null
}

export function readDiskConfig(source: NodeJS.ProcessEnv = env): DiskConfig {
    const reader = createEnvReader(source, DISK_ENV_SPEC)
    reader.group('S3 storage', ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'])
    return {
        s3Region: reader.optional('S3_REGION'),
        s3AccessKeyId: reader.optional('S3_ACCESS_KEY_ID'),
        s3SecretAccessKey: reader.optional('S3_SECRET_ACCESS_KEY'),
        s3Endpoint: reader.optional('S3_ENDPOINT'),
        s3Bucket: reader.optional('S3_BUCKET'),
        s3Prefix: reader.optional('S3_PREFIX'),
        s3StaticDataPrefix: reader.optional('S3_STATIC_DATA_PREFIX'),
        s3DynamicDataPrefix: reader.optional('S3_DYNAMIC_DATA_PREFIX'),
        configError: reader.error,
    }
}

const diskConfig: Readonly<DiskConfig> = Object.freeze(readDiskConfig())

export default diskConfig
