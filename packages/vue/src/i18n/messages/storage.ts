export const storageMessageDefaults = {
  workspace: 'Storage workspace',
  openWorkspace: 'Open workspace',
  newStoredDocument: 'New document',
  emptyStorageWorkspace: 'No stored documents yet.',
  loadingDocuments: 'Loading documents…',
  notConfigured: 'Configure storage before using this workspace.',
  providerS3: 'S3 bucket',
  notAServer:
    'Documents and libraries are kept in your bucket, with no server in between. To host OpenPencil for a team, run OpenPencil Cloud.',
  providerR2: 'Cloudflare R2',
  providerAmazonS3: 'Amazon S3',
  providerBackblaze: 'Backblaze B2',
  loadingWorkspace: 'Loading storage workspace…',
  copyCors: 'Copy CORS JSON',
  endpoint: 'Endpoint',
  bucket: 'Bucket',
  region: 'Region',
  addressing: 'Addressing style',
  addressingPath: 'Path-style (endpoint/bucket)',
  addressingVirtualHosted: 'Virtual-hosted (bucket.endpoint)',
  addressingHint:
    'Choose virtual-hosted if your provider rejects path-style requests, as Alibaba Cloud OSS does.',
  accessKeyID: 'Access key ID',
  secretAccessKey: 'Secret access key',
  providerS3Description: 'AWS S3, Backblaze B2, Cloudflare R2, MinIO, and compatible storage'
} as const
