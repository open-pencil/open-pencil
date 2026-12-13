import { stat, readFile } from '@tauri-apps/plugin-fs'

import { ResourceCache } from '@open-pencil/core/cache/resource'
import { parseFigFile } from '@open-pencil/core/io/formats/fig'
import {
  librarySummary,
  readPublishedLibraryRevision,
  type ComponentLibraryRevision,
  type LibraryCatalog,
  type LibrarySummary
} from '@open-pencil/core/library'
import { errorMessage } from '@open-pencil/std/errors'

import { StorageDocumentNotFoundError } from '@/app/integrations/storage/errors'
import type { StorageAdapter } from '@/app/integrations/storage/types'

/**
 * How many library documents a cache keeps read at once. A library read holds its graph and
 * images, so one used less recently is let go, and read again when asked for.
 */
const KEPT_LIBRARY_DOCUMENTS = 16

/** Library document catalogs by key, keeping the most recently used (`KEPT_LIBRARY_DOCUMENTS`). */
export class LibraryDocumentCatalogs {
  readonly #catalogs = new ResourceCache<string, LibraryDocumentCatalog>({
    maxEntries: KEPT_LIBRARY_DOCUMENTS
  })

  /**
   * The catalog kept for `key`, reading through the source `source` gives now, so a bucket whose
   * settings changed, such as its region, is read as they are; its read is kept while the source
   * reports the same version.
   */
  get(key: string, source: () => LibraryDocumentSource): LibraryDocumentCatalog {
    const kept = this.#catalogs.get(key)
    if (kept) {
      kept.readThrough(source())
      return kept
    }
    const catalog = new LibraryDocumentCatalog(source())
    this.#catalogs.set(key, catalog)
    return catalog
  }

  delete(key: string): void {
    this.#catalogs.delete(key)
  }
}

/** Where a library document's bytes come from: a file on disk, or a document in a bucket. */
export interface LibraryDocumentSource {
  /**
   * A mark that changes whenever the bytes do, such as a file's modification time, read without
   * the bytes; null when the source can't tell, and the bytes are read each time.
   */
  version(): Promise<string | null>
  read(): Promise<Uint8Array>
  /**
   * The bytes with the version of those very bytes, from one read: a source whose version is read
   * apart from its bytes could pair a version with bytes written after it.
   */
  readVersioned?(): Promise<{ bytes: Uint8Array; version: string | null }>
}

/**
 * The library file is there, but the app may not read it until the person says so: a desktop
 * file it was never given, or a browser file whose permission lapsed with the session.
 */
export class LibraryAccessError extends Error {
  constructor(options?: ErrorOptions) {
    super('The app may not read the library file yet', options)
    this.name = 'LibraryAccessError'
  }
}

/** There is no library file where the document says, or none the browser was given. */
export class LibraryFileMissingError extends Error {
  constructor(options?: ErrorOptions) {
    super('The library file is not where the document says', options)
    this.name = 'LibraryFileMissingError'
  }
}

/** The document is there, but it never published a library. */
export class LibraryNotPublishedError extends Error {
  constructor() {
    super('The document has not published a library')
    this.name = 'LibraryNotPublishedError'
  }
}

/**
 * A library its own document holds: the version the document last published, read from it, which
 * is the only version it serves. A document that uses an older one keeps what updates compare.
 */
export class LibraryDocumentCatalog implements LibraryCatalog {
  #source: LibraryDocumentSource
  #kept: { version: string; revision: ComponentLibraryRevision } | null = null

  constructor(source: LibraryDocumentSource) {
    this.#source = source
  }

  /** Reads the same document through `source` from now on. */
  readThrough(source: LibraryDocumentSource): void {
    this.#source = source
  }

  async latest(): Promise<ComponentLibraryRevision> {
    const asked = await this.#source.version()
    if (asked !== null && this.#kept?.version === asked) return this.#kept.revision
    const { bytes, version } = this.#source.readVersioned
      ? await this.#source.readVersioned()
      : { bytes: await this.#source.read(), version: asked }
    const graph = await parseFigFile(new Uint8Array(bytes).buffer)
    const revision = await readPublishedLibraryRevision(graph)
    if (!revision) throw new LibraryNotPublishedError()
    // A read whose version can't be told keeps nothing, not even the read before it, which the
    // file no longer holds.
    this.#kept = version === null ? null : { version, revision }
    return revision
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    return [librarySummary((await this.latest()).manifest)]
  }

  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    const revision = await this.latest()
    if (revision.manifest.libraryId !== libraryId) {
      throw new Error(`The document holds another library: ${revision.manifest.libraryId}`)
    }
    if (revisionId && revisionId !== revision.manifest.revisionId) {
      throw new Error(`Library revision not found: ${libraryId}/${revisionId}`)
    }
    return revision
  }

  publishRevision(): Promise<ComponentLibraryRevision> {
    return Promise.reject(new Error('A library publishes from its own document'))
  }
}

/** What a desktop file read threw, as the person can act on it: give the file, or find it. */
function desktopReadError(error: unknown): unknown {
  const message = errorMessage(error)
  if (message.startsWith('forbidden path')) return new LibraryAccessError({ cause: error })
  if (/no such file|not found|os error 2|cannot find/i.test(message)) {
    return new LibraryFileMissingError({ cause: error })
  }
  return error
}

/** A library file on the desktop, by its absolute path. */
export function desktopLibraryFile(path: string): LibraryDocumentSource {
  const version = async () => {
    try {
      const info = await stat(path)
      return `${info.mtime?.getTime() ?? 0}:${info.size}`
    } catch (error) {
      throw desktopReadError(error)
    }
  }
  const read = async () => {
    try {
      return await readFile(path)
    } catch (error) {
      throw desktopReadError(error)
    }
  }
  return {
    version,
    read,
    // The file's time and size around the read: bytes read while the file changed belong to no
    // version, and are not kept as any.
    async readVersioned() {
      const before = await version()
      const bytes = await read()
      return { bytes, version: before === (await version()) ? before : null }
    }
  }
}

/** A library file a browser was given, read while its permission holds. */
export function browserLibraryFile(handle: FileSystemFileHandle): LibraryDocumentSource {
  const file = async () => {
    const permission = await handle.queryPermission?.({ mode: 'read' })
    if (permission && permission !== 'granted') throw new LibraryAccessError()
    try {
      return await handle.getFile()
    } catch (error) {
      throw new LibraryFileMissingError({ cause: error })
    }
  }
  const versionOf = (read: File) => `${read.lastModified}:${read.size}`
  return {
    version: async () => versionOf(await file()),
    read: async () => new Uint8Array(await (await file()).arrayBuffer()),
    // One snapshot of the file gives its bytes and their version together.
    async readVersioned() {
      const read = await file()
      return { bytes: new Uint8Array(await read.arrayBuffer()), version: versionOf(read) }
    }
  }
}

/** A library document in a storage bucket. */
export function bucketLibraryDocument(
  adapter: StorageAdapter,
  documentId: string
): LibraryDocumentSource {
  const read = async () => (await adapter.getDocument(documentId)).bytes
  return {
    // The document's own bytes mark its version, not its metadata, which outlives a delete that
    // removed only the document.
    async version() {
      return (await adapter.getDocumentRevision?.(documentId)) ?? null
    },
    read,
    async readVersioned() {
      if (!adapter.getDocumentObject) return { bytes: await read(), version: null }
      const { bytes, etag } = await adapter.getDocumentObject(documentId)
      if (!bytes) throw new StorageDocumentNotFoundError(`Document not found: ${documentId}`)
      return { bytes, version: etag }
    }
  }
}
