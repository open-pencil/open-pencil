import type { DBSchema } from 'idb'

import type { LibrarySummary } from '@open-pencil/core/library'

import { libraryKey } from '@/app/libraries/keys'
import {
  APP_DATABASE_NAMES,
  connectAppDatabase,
  defineAppDatabase,
  type AppDatabase
} from '@/app/storage/idb'

/** A library file a browser was given, and the library it published when last read. */
export interface KeptLibraryFile {
  handle: FileSystemFileHandle
  summary: LibrarySummary
}

interface LibraryFilesDatabase extends DBSchema {
  handles: { key: string; value: KeptLibraryFile }
}

const libraryFilesDatabase = defineAppDatabase<LibraryFilesDatabase>({
  name: APP_DATABASE_NAMES.libraryFiles,
  version: 1,
  callbacks: {
    upgrade(db) {
      if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles')
    }
  }
})

/**
 * The library files a browser was given, kept so it reads each again without asking for it. Only
 * a cache: a browser forgets them with its site data, and a document names its library files
 * itself.
 */
export class LibraryFileHandles {
  readonly #database: AppDatabase<LibraryFilesDatabase>

  constructor(databaseName: string = libraryFilesDatabase.name) {
    this.#database = connectAppDatabase({ ...libraryFilesDatabase, name: databaseName })
  }

  /** The library file named `name` the browser was given for `libraryId`. */
  async kept(libraryId: string, name: string): Promise<KeptLibraryFile | null> {
    return (await (await this.#database.open()).get('handles', libraryKey(libraryId, name))) ?? null
  }

  /** Every library file the browser was given, to offer them in Browse libraries. */
  async all(): Promise<KeptLibraryFile[]> {
    return (await this.#database.open()).getAll('handles')
  }

  /** Closes the connection to the kept files; the next read opens it again. */
  close(): Promise<void> {
    return this.#database.close()
  }

  async keep(file: KeptLibraryFile): Promise<void> {
    // Its library and its name, which is all a browser tells of where it is, so two files of one
    // library, as a library file and its copy, are kept apart.
    const key = libraryKey(file.summary.libraryId, file.handle.name)
    await (await this.#database.open()).put('handles', file, key)
  }
}

const handles = new LibraryFileHandles()

export function keptLibraryFile(libraryId: string, name: string): Promise<KeptLibraryFile | null> {
  return handles.kept(libraryId, name)
}

export function keptLibraryFiles(): Promise<KeptLibraryFile[]> {
  return handles.all()
}

export function keepLibraryFile(file: KeptLibraryFile): Promise<void> {
  return handles.keep(file)
}
