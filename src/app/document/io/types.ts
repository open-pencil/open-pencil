import type { StorageDocumentBinding } from '@/app/integrations/storage/types'
import type { RoomSaveMark, StorageSaveBase } from '@/app/storage/sync/types'

/**
 * The `.fig` a save writes, streaming as it is encoded, with the room the tab followed as the file
 * was captured: a storage save names that room only if the tab still follows it once written.
 */
export type DocumentFileStream = {
  stream: ReadableStream<Uint8Array>
  room: RoomSaveMark | null
}

export type DocumentSourceIdentity = Readonly<{
  handle: FileSystemFileHandle | null
  path: string | null
}>

/**
 * A place outside the app that keeps the document's file, such as the page the app is framed in:
 * a save hands it the file and counts once it answers.
 */
export type DocumentKeeper = {
  keep: (file: File) => Promise<void>
}

export type DocumentSourceAccess = {
  getFileHandle: () => FileSystemFileHandle | null
  setFileHandle: (handle: FileSystemFileHandle | null) => void
  getFilePath: () => string | null
  setFilePath: (path: string | null) => void
  getDownloadName: () => string | null
  setDownloadName: (name: string | null) => void
  getStorageBinding: () => StorageDocumentBinding | null
  /** Binds the document to stored `binding`; another document starts with no save base. */
  setStorageBinding: (binding: StorageDocumentBinding | null) => void
  /** What the document's content was made from, which its next storage save builds on. */
  getStorageSaveBase: () => StorageSaveBase | null
  setStorageSaveBase: (base: StorageSaveBase | null) => void
  /** The room a storage save is made in now, with the room's edits; null when it is no room's. */
  getStorageSaveRoom: () => RoomSaveMark | null
  /** Has storage saves read their room from `read`, or from nothing. */
  setStorageSaveRoom: (read: (() => RoomSaveMark | null) | null) => void
  getDocumentKeeper: () => DocumentKeeper | null
  setDocumentKeeper: (keeper: DocumentKeeper | null) => void
  /** Whether saving writes in place rather than asking for a location. */
  hasWritableSource: () => boolean
  setSourceIdentity: (identity: DocumentSourceIdentity) => void
  getSavedVersion: () => number
  setSavedVersion: (version: number) => void
  setLastWriteTime: (time: number) => void
  getSourceModified: () => number | null
  setSourceModified: (time: number | null) => void
}
