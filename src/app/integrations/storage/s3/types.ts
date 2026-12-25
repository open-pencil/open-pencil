/**
 * Where a request names the bucket: in the path, `{endpoint}/{bucket}/{key}`, which most providers
 * and self-hosted servers accept, or in the host, `{bucket}.{endpoint}/{key}`, which some require.
 */
export const S3_ADDRESSING_STYLES = ['path', 'virtual-hosted'] as const

export type S3AddressingStyle = (typeof S3_ADDRESSING_STYLES)[number]

export type S3CompatibleConfig = {
  endpoint: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  region?: string
  /** Defaults to `path`. */
  addressing?: S3AddressingStyle
}

export type S3ConnectionResult = {
  ok: boolean
  message: string
  corsApplied: boolean
  isCORSFailure: boolean
  corsError: string | null
}
