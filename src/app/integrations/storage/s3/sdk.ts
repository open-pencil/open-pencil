import { S3Client } from '@aws-sdk/client-s3'
import { FetchHttpHandler } from '@smithy/fetch-http-handler'
import { hasProtocol } from 'ufo'

import { inferS3Region } from '@/app/integrations/storage/s3/region'
import type { S3CompatibleConfig } from '@/app/integrations/storage/s3/types'

export {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3ServiceException,
  paginateListObjectsV2
} from '@aws-sdk/client-s3'

function resolveS3Region(config: S3CompatibleConfig): string {
  const explicit = config.region?.trim()
  if (explicit) return explicit
  return inferS3Region(config.endpoint)
}

function normalizeEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, '')
  if (!trimmed) throw new Error('S3 endpoint is required')
  return hasProtocol(trimmed, { strict: true }) ? trimmed : `https://${trimmed}`
}

/** Alibaba Cloud OSS rejects path-style bucket requests with SecondLevelDomainForbidden. */
function isAliyunOssEndpoint(endpoint: string): boolean {
  return new URL(normalizeEndpoint(endpoint)).hostname.toLowerCase().endsWith('.aliyuncs.com')
}

export function createS3Client(config: S3CompatibleConfig, customFetch: typeof fetch): S3Client {
  return new S3Client({
    endpoint: normalizeEndpoint(config.endpoint),
    region: resolveS3Region(config),
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey
    },
    // Path-style {endpoint}/{bucket}/{key} works with B2, MinIO, R2, rclone, and AWS;
    // Alibaba Cloud OSS only accepts virtual-hosted buckets.
    forcePathStyle: !isAliyunOssEndpoint(config.endpoint),
    // Default CRC32 checksums are rejected by several S3-compatible providers.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    // storageFetch already bounds every attempt; retries would multiply its timeout.
    maxAttempts: 1,
    requestHandler: new FetchHttpHandler({
      customFetch,
      // Never send cookies; avoids credentialed CORS mode.
      credentials: 'omit',
      // Objects change under the same URL, and a ranged read answered with 200 would
      // otherwise be cached as the whole object and returned for the next full read.
      cache: 'no-store'
    })
  })
}
