import type { DBSchema } from 'idb'

import type { LibrarySummary } from '@open-pencil/core/library'

import { APP_DATABASE_NAMES, connectAppDatabase, defineAppDatabase } from '@/app/storage/idb'

/** A library file a browser was given, and the library it published when last read. */
export interface KeptLibraryFile {
  handle: FileSystemFileHandle
  summary: LibrarySummary
}

interface LibraryFilesDatabase extends DBSchema {
  handles: { key: string; value: KeptLibraryFile }
}

const database = connectAppDatabase(
  defineAppDatabase<LibraryFilesDatabase>({
    name: APP_DATABASE_NAMES.libraryFiles,
    version: 1,
    callbacks: {
      upgrade(db) {
        if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles')
      }
    }
  })
)

/**
 * A kept file's key: its library and its name, which is all a browser tells of where it is, so
 * two files publishing the same library, as a library file and its copy, are kept apart.
 */
function handleKey(libraryId: string, name: string): string {
  return `${libraryId}\u0000${name}`
}

/**
 * The library file named `name` a browser was given for `libraryId`, kept so it reads the file
 * again without asking for it. Only a cache: a browser forgets it with its site data, and a
 * document names its library files itself.
 */
export async function keptLibraryFile(
  libraryId: string,
  name: string
): Promise<KeptLibraryFile | null> {
  return (await (await database.open()).get('handles', handleKey(libraryId, name))) ?? null
}

/** Every library file the browser was given, to offer them in Browse libraries. */
export async function keptLibraryFiles(): Promise<KeptLibraryFile[]> {
  return (await database.open()).getAll('handles')
}

export async function keepLibraryFile(file: KeptLibraryFile): Promise<void> {
  await (
    await database.open()
  ).put('handles', file, handleKey(file.summary.libraryId, file.handle.name))
}
