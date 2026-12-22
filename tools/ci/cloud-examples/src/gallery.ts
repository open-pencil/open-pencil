import { isEqual, pick } from 'es-toolkit'
import { unzipSync } from 'fflate'

import {
  cloudChecksum,
  prepareCloudDocument,
  saveCloudDocument,
  type CloudAPIClient,
  type CloudObjectFetch,
  type PreparedCloudDocument
} from '@open-pencil/cloud/client'
import type { DocumentCredit, DocumentSummary, DocumentVersion } from '@open-pencil/cloud/contract'
import { figArchiveKind } from '@open-pencil/fig'

/** What publishing needs of the API client, so tests can pass a fake one. */
export type GalleryClient = Pick<
  CloudAPIClient,
  | 'listDocuments'
  | 'createDocument'
  | 'updateDocument'
  | 'getDocument'
  | 'listDocumentVersions'
  | 'saveDocumentVersion'
  | 'requestImageUploads'
  | 'commitImageUploads'
  | 'createUpload'
  | 'commitUpload'
>

/** A release the examples are published for, named as a version of each. */
export type GalleryRelease = { name: string; description: string }

/** What publishing did to one example's document. */
export type ExampleOutcome = {
  name: string
  documentId: string
  created: boolean
  uploaded: boolean
  /** Whether its description, license, or credits changed now. */
  described: boolean
  /** Whether the release was named now, already was, or none was given. */
  version: 'named' | 'existing' | null
  /**
   * The version named after the release, which a library is published on: whether one already
   * is, and whether the version holds the file built now, which a library built from that file
   * must describe. Null without a release.
   */
  release: { versionId: string; library: boolean; holdsBuild: boolean } | null
}

/** The workspace document an example is published as, by its exact name; one at most. */
async function exampleDocument(
  cloud: GalleryClient,
  workspaceId: string,
  name: string
): Promise<DocumentSummary | null> {
  const matches = (await cloud.listDocuments(workspaceId)).filter(
    (document) => document.name === name
  )
  if (matches.length > 1) {
    throw new Error(`The gallery has ${matches.length} documents named "${name}"; keep one`)
  }
  return matches[0] ?? null
}

/** The document's named version called `name`, looking through all of its history, if any. */
async function namedVersion(
  cloud: GalleryClient,
  documentId: string,
  name: string
): Promise<DocumentVersion | null> {
  let before: string | undefined
  for (;;) {
    const page = await cloud.listDocumentVersions(documentId, { before, limit: 100 })
    const found = page.versions.find((version) => version.kind === 'named' && version.name === name)
    if (found) return found
    if (!page.nextCursor) return null
    before = page.nextCursor
  }
}

/** An archive's entries by name, unpacked, so two archives compare by what they hold. */
function entries(archive: Uint8Array): Record<string, number[]> {
  return Object.fromEntries(
    Object.entries(unzipSync(archive)).map(([name, bytes]) => [name, [...bytes]])
  )
}

/**
 * Whether two documents hold the same images: each name with the same contents. Names count, since
 * the file is put back together from them, so two images that swapped contents differ.
 */
export function sameImages(
  stored: readonly { name: string; checksum: string }[],
  prepared: readonly { name: string; checksum: string }[]
): boolean {
  const pairs = (images: readonly { name: string; checksum: string }[]) =>
    images.map((image) => `${image.name}\n${image.checksum}`).sort()
  return isEqual(pairs(stored), pairs(prepared))
}

/**
 * Whether the document's current revision holds what `prepared` does: the same images, the same
 * cover, and the same entries in the stored file. Splitting writes new timestamps into the archive,
 * so its checksum changes on every run and only the contents tell an unchanged file.
 */
async function storedMatches(
  cloud: GalleryClient,
  documentId: string,
  prepared: PreparedCloudDocument,
  cover: string | null,
  objectFetch: CloudObjectFetch
): Promise<boolean> {
  const stored = await cloud.getDocument(documentId)
  if (!sameImages(stored.images, prepared.images) || stored.cover !== cover) return false
  if (stored.checksum === prepared.checksum) return true
  const response = await objectFetch(stored.download.url, {
    method: stored.download.method,
    headers: stored.download.headers
  })
  if (!response.ok) throw new Error(`The stored file answered HTTP ${response.status}`)
  return isEqual(entries(new Uint8Array(await response.arrayBuffer())), entries(prepared.lean))
}

/**
 * Publishes one example to the gallery workspace as the editor saves a document: created on its
 * first run, a new revision only when the file or its cover changed, its description, license,
 * and credits set when they differ (before the first file is saved, after any later one), and,
 * for a release, its current state named after it once.
 * Running it again with the same file, description, credits, and release changes nothing.
 */
export async function publishExample(input: {
  cloud: GalleryClient
  workspaceId: string
  name: string
  description: string
  /** The license the example is shared under, as an SPDX identifier; null for none said. */
  license: string | null
  /** The works it is made from, which its gallery page credits. */
  credits: readonly DocumentCredit[]
  bytes: Uint8Array
  /** The cover the editor would draw for the file (`exampleCover`); null for none. */
  cover: Uint8Array | null
  release?: GalleryRelease
  objectFetch: CloudObjectFetch
}): Promise<ExampleOutcome> {
  const { cloud, workspaceId, name } = input
  const kind = figArchiveKind(input.bytes) ?? 'design'
  const existing = await exampleDocument(cloud, workspaceId, name)
  const document = existing ?? (await cloud.createDocument(workspaceId, { name, kind }))
  const about = {
    description: input.description,
    license: input.license,
    credits: [...input.credits]
  }
  const described = !isEqual(pick(document, ['description', 'license', 'credits']), about)
  // A saved file is public in the gallery. The first is described before it goes up, so it is
  // never listed without the license and credits it is shared under; a later one after, so the
  // file already listed never shows what was written for one that failed to save.
  const unpublished = !document.currentRevisionId
  if (described && unpublished) await cloud.updateDocument(document.id, about)
  const prepared = await prepareCloudDocument(input.bytes)
  const cover = input.cover ? await cloudChecksum(input.cover) : null
  const uploaded =
    unpublished || !(await storedMatches(cloud, document.id, prepared, cover, input.objectFetch))
  if (uploaded) {
    await saveCloudDocument({
      cloud,
      documentId: document.id,
      document: prepared,
      name,
      kind,
      baseRevision: document.currentRevisionId,
      cover: input.cover,
      objectFetch: input.objectFetch
    })
  }
  if (described && !unpublished) await cloud.updateDocument(document.id, about)
  let version: ExampleOutcome['version'] = null
  let release: ExampleOutcome['release'] = null
  if (input.release) {
    const named = await namedVersion(cloud, document.id, input.release.name)
    version = named ? 'existing' : 'named'
    const saved = named ?? (await cloud.saveDocumentVersion(document.id, input.release))
    release = {
      versionId: saved.id,
      library: Boolean(saved.library),
      // Named now, it is the file just saved; named before, only while nothing replaced it.
      holdsBuild: !named || (named.current && !uploaded)
    }
  }
  return {
    name,
    documentId: document.id,
    created: !existing,
    uploaded,
    described,
    version,
    release
  }
}

/** One line for the log: what happened to an example's document. */
export function describeOutcome(outcome: ExampleOutcome): string {
  const steps = [
    outcome.created ? 'created' : null,
    outcome.uploaded ? 'uploaded a new revision' : 'unchanged',
    outcome.described ? 'described' : null,
    outcome.version === 'named' ? 'named the release' : null,
    outcome.version === 'existing' ? 'release already named' : null
  ].filter((step) => step !== null)
  return `${outcome.name} (${outcome.documentId}): ${steps.join(', ')}`
}
