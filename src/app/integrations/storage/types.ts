import type { CloudTransferProgress } from '@open-pencil/cloud/client'
import type { SkiaRenderer } from '@open-pencil/core/canvas'
import type { DocumentKind, SceneGraph } from '@open-pencil/scene-graph'

import type { CredentialResolver } from '@/app/settings/credentials/types'

export type StorageProviderID = string
export type StorageFieldID = string

/**
 * Where documents live: a provider, the account or server profile used with it, and, for
 * providers that hold several collections such as Cloud workspaces, which one.
 */
export type StorageLocation = {
  providerId: StorageProviderID
  /** Defaults to `default`, the one profile of single-account providers. */
  profileId?: string
  containerId?: string
}

export type StorageDocumentBinding = StorageLocation & {
  documentId: string
}

/** How much of a transfer is done, for every provider as for Cloud's object uploads. */
export type StorageTransferProgress = CloudTransferProgress

export type StorageDocumentMetadata = {
  name: string
  updatedAt: string
}

export type StorageDocument = StorageDocumentMetadata & {
  id: string
  /** A design or a board, when the provider lists it; providers that cannot say leave it out. */
  kind?: DocumentKind
  thumbnailURL?: string | null
  metadataAuthoritative?: boolean
  /**
   * The provider's opaque version of the stored bytes, for providers that track revisions. A
   * local copy based on the same revision is current.
   */
  revision?: string | null
  /** The library the document was published as, when the provider keeps libraries. */
  library?: { name: string } | null
}

/** Stored bytes and the revision they are, when the provider tracks revisions. */
export type StorageDocumentContent = {
  bytes: Uint8Array
  revision: string | null
}

export type StoragePutOptions = {
  /**
   * The revision the local bytes were edited from. A provider that tracks revisions refuses
   * the write with `StorageRevisionConflictError` when the stored revision has moved on.
   */
  baseRevision?: string | null
  /** The cover the save drew, which a provider that shows covers, as Cloud does, stores with it. */
  cover?: Uint8Array | null
  /**
   * The layers with a status in the saved file, for a provider that reports status changes, as
   * Cloud's webhooks do; undefined when the save could not tell them.
   */
  statuses?: StorageLayerStatus[]
}

/** A layer with a status in a saved file, and the state it shows. */
export type StorageLayerStatus = {
  id: string
  name: string
  status: { id: string; name: string }
}

/**
 * The layers with a status in `graph` as a provider sends them, or undefined when it cannot tell
 * them all, which leaves the provider's last list as it was.
 */
export type StorageStatusLister = (graph: SceneGraph) => StorageLayerStatus[] | undefined

/**
 * Draws a cover of `graph` with `renderer`, starting from `pageId`, the page in view; null when
 * there is nothing to draw.
 */
export type StorageCoverDrawer = (
  graph: SceneGraph,
  renderer: SkiaRenderer,
  pageId: string
) => Uint8Array | null

export type StoragePutResult = {
  /** The revision the write created, or null when the provider does not track revisions. */
  revision: string | null
}

export type StorageUsage = {
  bytesUsed: number
  objectCount: number
  documentCount: number
}

export type StorageConnectionResult = {
  ok: boolean
  message: string
}

export interface LibraryObjectSummary {
  key: string
  size: number | null
  etag: string | null
}

export interface LibraryObjectValue {
  bytes: Uint8Array | null
  etag: string | null
}

export interface LibraryObjectWriteOptions {
  ifMatch?: string
  ifNoneMatch?: '*'
}

export interface LibraryObjectStore {
  getObject(key: string): Promise<Uint8Array | null>
  getObjectValue?(key: string): Promise<LibraryObjectValue>
  putObject(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    options?: LibraryObjectWriteOptions
  ): Promise<void>
  listObjects(prefix: string): Promise<LibraryObjectSummary[]>
}

export interface StorageAdapter {
  testConnection(): Promise<StorageConnectionResult>
  listDocuments(): Promise<StorageDocument[]>
  getDocument(
    id: string,
    onProgress?: (progress: StorageTransferProgress) => void,
    signal?: AbortSignal
  ): Promise<StorageDocumentContent>
  putDocument(
    id: string,
    bytes: Uint8Array,
    metadata: StorageDocumentMetadata,
    onProgress?: (progress: StorageTransferProgress) => void,
    options?: StoragePutOptions
  ): Promise<StoragePutResult>
  deleteDocument(id: string): Promise<void>
  /**
   * The document's name and time, and, from a provider that tracks revisions, the revision it is
   * at, so a local copy is judged current by it; null for a document that is not there.
   */
  getDocumentMetadata?(
    id: string
  ): Promise<(StorageDocumentMetadata & Pick<StorageDocument, 'revision'>) | null>
  /**
   * A mark of the document's stored bytes that changes whenever they do, read without them; null
   * when the document is not there.
   */
  getDocumentRevision?(id: string): Promise<string | null>
  /**
   * The document's stored bytes with the mark `getDocumentRevision` reports for them, from one
   * read; null bytes when the document is not there.
   */
  getDocumentObject?(id: string): Promise<LibraryObjectValue>
  getUsage(): Promise<StorageUsage>
  getThumbnail?(id: string): Promise<Uint8Array | null>
  libraryObjects?: LibraryObjectStore
}

export type StoragePreferenceField = {
  id: StorageFieldID
  label: string
  required?: boolean
  placeholder?: string
} & (
  | { kind: 'text' | 'url' }
  /** One of a few values; the first applies until the user picks another. */
  | { kind: 'choice'; choices: readonly [string, ...string[]] }
)

export type StorageCredentialField = {
  id: StorageFieldID
  label: string
  required?: boolean
  placeholder?: string
}

export type StorageProviderRuntime = {
  preferences: Readonly<Record<StorageFieldID, string>>
  resolveCredential(field: StorageFieldID): Promise<string | null>
  profileId: string
  containerId?: string
}

export type StorageProviderRegistration = {
  id: StorageProviderID
  label: string
  description: string
  preferenceFields: readonly StoragePreferenceField[]
  credentialFields: readonly StorageCredentialField[]
  /**
   * Whether the provider keeps its documents' comments itself, as Cloud does: the files it stores
   * then leave them out, and the app reads them from the provider.
   */
  keepsComments?: boolean
  /**
   * Draws the cover the provider shows of each saved file, as Cloud's gallery and link previews
   * do; a provider without one shows none, and its saves draw none.
   */
  drawCover?: StorageCoverDrawer
  /**
   * Lists the layers with a status in each saved file, which the provider compares between saves,
   * as Cloud's webhooks do; a provider without one gets none.
   */
  listStatuses?: StorageStatusLister
  createAdapter(runtime: StorageProviderRuntime): StorageAdapter
}

export type StorageAdapterContext = {
  preferences: Readonly<Record<StorageFieldID, string>>
  credentials: CredentialResolver
  profileId?: string
  containerId?: string
}
