import { shallowRef } from 'vue'

import type { DocumentKeeper, DocumentSourceIdentity } from '@/app/document/io/types'
import type { StorageDocumentBinding } from '@/app/integrations/storage/types'
import type { StorageSaveBase } from '@/app/storage/sync/types'
import { isTauri } from '@/app/tauri/env'

export function createDocumentSourceState() {
  // Reactive, so the File menu follows a document saved to a file mid-session.
  const fileHandle = shallowRef<FileSystemFileHandle | null>(null)
  const filePath = shallowRef<string | null>(null)
  let downloadName: string | null = null
  // Reactive, so the desktop hears the file of a document imported from another format.
  const sourceIdentity = shallowRef<DocumentSourceIdentity>({ handle: null, path: null })
  // Reactive too, so the status beside the name follows a document saved to storage.
  const storageBinding = shallowRef<StorageDocumentBinding | null>(null)
  // What the stored document's content in this tab was made from; see `StorageSaveBase`.
  /** Observable, so a room's saver can tell the saves it made. */
  const storageSaveBase = shallowRef<StorageSaveBase | null>(null)
  // Which room a storage save is written for, as the tab's room says; see `StorageSaveBase`.
  let storageSaveRoom: (() => string | null) | null = null
  const keeper = shallowRef<DocumentKeeper | null>(null)
  let savedVersion = 0
  let lastWriteTime = 0
  // When the file was changed as the document last read or wrote it; see `RecoverySource`.
  // Reactive too, so a tab's preview follows the time a save or reload reads.
  const sourceModified = shallowRef<number | null>(null)

  return {
    getFileHandle: () => fileHandle.value,
    setFileHandle: (handle: FileSystemFileHandle | null) => {
      fileHandle.value = handle
    },
    getFilePath: () => filePath.value,
    setFilePath: (path: string | null) => {
      filePath.value = path
    },
    getDownloadName: () => downloadName,
    setDownloadName: (name: string | null) => {
      downloadName = name
    },
    getSourceIdentity: () => sourceIdentity.value,
    setSourceIdentity: (identity: DocumentSourceIdentity) => {
      sourceIdentity.value = identity
    },
    getStorageBinding: () => storageBinding.value,
    setStorageBinding: (binding: StorageDocumentBinding | null) => {
      if (binding !== storageBinding.value) storageSaveBase.value = null
      storageBinding.value = binding
    },
    getStorageSaveBase: () => storageSaveBase.value,
    setStorageSaveBase: (base: StorageSaveBase | null) => {
      storageSaveBase.value = base
    },
    getStorageSaveRoom: () => storageSaveRoom?.() ?? null,
    setStorageSaveRoom: (read: (() => string | null) | null) => {
      storageSaveRoom = read
    },
    getDocumentKeeper: () => keeper.value,
    setDocumentKeeper: (next: DocumentKeeper | null) => {
      keeper.value = next
    },
    /**
     * Whether saving writes in place: to storage, a file the browser granted, a desktop file, or
     * the page that keeps the document. A browser document's path is the URL it was opened from,
     * which nothing can write to.
     */
    hasWritableSource: () =>
      !!storageBinding.value ||
      !!keeper.value ||
      !!fileHandle.value ||
      (!!filePath.value && isTauri()),
    getSavedVersion: () => savedVersion,
    setSavedVersion: (version: number) => {
      savedVersion = version
    },
    getSourceModified: () => sourceModified.value,
    setSourceModified: (time: number | null) => {
      sourceModified.value = time
    },
    getLastWriteTime: () => lastWriteTime,
    setLastWriteTime: (time: number) => {
      lastWriteTime = time
    }
  }
}
