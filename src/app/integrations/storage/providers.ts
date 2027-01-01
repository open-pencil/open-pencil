import { CLOUD_STORAGE_PROVIDERS } from '@/app/cloud/integration/storage'

import { defineStorageProvider, StorageProviderRegistry } from './registry'
import { createS3StorageAdapter } from './s3/adapter'
import { S3_ADDRESSING_STYLES } from './s3/types'
import type { StorageCoverDrawer, StorageStatusLister } from './types'

export const S3_STORAGE_PROVIDER = defineStorageProvider({
  id: 's3-compatible',
  label: 'S3 bucket',
  description: 'AWS S3, Backblaze B2, Cloudflare R2, MinIO, and compatible storage',
  preferenceFields: [
    { id: 'endpoint', label: 'Endpoint', kind: 'url', required: true },
    { id: 'bucket', label: 'Bucket', kind: 'text', required: true },
    { id: 'region', label: 'Region', kind: 'text' },
    {
      id: 'addressing',
      label: 'Addressing style',
      kind: 'choice',
      choices: S3_ADDRESSING_STYLES
    }
  ],
  credentialFields: [
    { id: 'access-key-id', label: 'Access key ID', required: true },
    { id: 'secret-access-key', label: 'Secret access key', required: true }
  ],
  createAdapter: createS3StorageAdapter
})

export const storageProviderRegistry = new StorageProviderRegistry([
  S3_STORAGE_PROVIDER,
  ...CLOUD_STORAGE_PROVIDERS
])

/** How documents stored with this provider draw the cover it shows; undefined for none. */
export function storageCoverDrawer(providerId: string | undefined): StorageCoverDrawer | undefined {
  return storageProviderRegistry.list().find((provider) => provider.id === providerId)?.drawCover
}

/** How documents stored with this provider list their layers' statuses; undefined for none. */
export function storageStatusLister(
  providerId: string | undefined
): StorageStatusLister | undefined {
  return storageProviderRegistry.list().find((provider) => provider.id === providerId)?.listStatuses
}

/** Whether documents stored with this provider leave their comments to it. */
export function storageKeepsComments(providerId: string | undefined): boolean {
  return storageProviderRegistry
    .list()
    .some((provider) => provider.id === providerId && provider.keepsComments === true)
}
