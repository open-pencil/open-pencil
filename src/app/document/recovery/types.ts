/**
 * The file a copy's document was saved to, and its modified time when the document last read or
 * wrote it. A restored copy goes back to that file, unsaved; a later time means the file changed
 * since.
 */
export interface RecoverySource {
  /** The desktop app's path. */
  path: string | null
  /** The browser's handle. */
  handle: FileSystemFileHandle | null
  modified: number | null
}

export interface RecoverySnapshotMeta {
  id: string
  /** The app session that wrote the copy; a copy no running session holds is left to recover. */
  sessionId: string
  documentName: string
  updatedAt: string
  byteLength: number
  formatVersion: 1
  /** Missing on copies of documents with no file, and on copies from before it was kept. */
  source?: RecoverySource | null
}

export interface RecoverySnapshot extends RecoverySnapshotMeta {
  /** A Blob, which the browser keeps on disk: Chromium reads no file of 2 GiB in one call. */
  figBytes: Blob
}

export interface RecoverySnapshotInput {
  id: string
  sessionId: string
  documentName: string
  source?: RecoverySource | null
  figBytes: Uint8Array | Blob
  /** The PNG its Home card shows; a write without one leaves the copy without a cover. */
  cover?: Uint8Array | null
}

export interface RecoveryStore {
  list(): Promise<RecoverySnapshotMeta[]>
  read(id: string): Promise<RecoverySnapshot | null>
  /** The cover stored with the copy, or null when it has none or is gone. */
  readCover(id: string): Promise<Uint8Array | null>
  write(input: RecoverySnapshotInput): Promise<RecoverySnapshotMeta>
  remove(id: string): Promise<void>
  /**
   * Hands a stored copy from the session `from` to `sessionId` without touching its bytes. False
   * when it is gone or another session has it by now, so of two windows only one gets it.
   */
  claim(id: string, sessionId: string, from: string): Promise<boolean>
  clear(): Promise<void>
}
