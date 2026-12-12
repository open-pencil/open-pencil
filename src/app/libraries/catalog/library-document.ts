import { stat, readFile } from '@tauri-apps/plugin-fs'

import { parseFigFile } from '@open-pencil/core/io/formats/fig'
import {
  librarySummary,
  readPublishedLibraryRevision,
  type ComponentLibraryRevision,
  type LibraryCatalog,
  type LibrarySummary
} from '@open-pencil/core/library'

import type { StorageAdapter } from '@/app/integrations/storage/types'

/** Where a library document's bytes come from: a file on disk, or a document in a bucket. */
export interface LibraryDocumentSource {
  /**
   * A mark that changes whenever the bytes do, such as a file's modification time, read without
   * the bytes; null when the source can't tell, and the bytes are read each time.
   */
  version(): Promise<string | null>
  read(): Promise<Uint8Array>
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
  readonly #source: LibraryDocumentSource
  #kept: { version: string; revision: ComponentLibraryRevision } | null = null

  constructor(source: LibraryDocumentSource) {
    this.#source = source
  }

  async latest(): Promise<ComponentLibraryRevision> {
    const version = await this.#source.version()
    if (version !== null && this.#kept?.version === version) return this.#kept.revision
    const bytes = await this.#source.read()
    const graph = await parseFigFile(new Uint8Array(bytes).buffer)
    const revision = await readPublishedLibraryRevision(graph)
    if (!revision) throw new LibraryNotPublishedError()
    if (version !== null) this.#kept = { version, revision }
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

/** A library file on the desktop, by its absolute path. */
export function desktopLibraryFile(path: string): LibraryDocumentSource {
  return {
    async version() {
      const info = await stat(path)
      return `${info.mtime?.getTime() ?? 0}:${info.size}`
    },
    read: () => readFile(path)
  }
}

/** A library document in a storage bucket. */
export function bucketLibraryDocument(
  adapter: StorageAdapter,
  documentId: string
): LibraryDocumentSource {
  return {
    async version() {
      const metadata = await adapter.getDocumentMetadata?.(documentId)
      return metadata?.updatedAt ?? null
    },
    async read() {
      return (await adapter.getDocument(documentId)).bytes
    }
  }
}
