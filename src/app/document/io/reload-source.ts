import { readFile as tauriRead } from '@tauri-apps/plugin-fs'

import { parseFigFile, readFigFile } from '@open-pencil/core/io/formats/fig'

import { isFigArchiveName } from '@/app/document/io/names'
import { isTauri } from '@/app/tauri/env'

export type ReloadSourceOptions = {
  filePath: string | null
  fileHandle: FileSystemFileHandle | null
  signal?: AbortSignal
}

/** A pixel document from its `.aseprite`, with the sprite reader loaded on first use. */
async function readSprite(name: string, data: Uint8Array) {
  const { readAsepriteDocument } = await import('@open-pencil/core/io/formats/aseprite')
  return readAsepriteDocument({ name, data })
}

export async function readReloadSource({ filePath, fileHandle, signal }: ReloadSourceOptions) {
  signal?.throwIfAborted()
  if (filePath && isTauri()) {
    const bytes = await tauriRead(filePath)
    signal?.throwIfAborted()
    // The other file a document saves back to is pixel art's `.aseprite`.
    if (!isFigArchiveName(filePath)) return readSprite(filePath, bytes)
    // Parsed from the bytes as read: copying them into a Blob and a File first held the file
    // three more times while the open document was still in memory.
    const buffer =
      bytes.buffer instanceof ArrayBuffer && bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer
        : bytes.slice().buffer
    return parseFigFile(buffer, { populate: 'first-page', signal })
  }

  if (fileHandle) {
    const file = await fileHandle.getFile()
    signal?.throwIfAborted()
    if (!isFigArchiveName(file.name)) {
      return readSprite(file.name, new Uint8Array(await file.arrayBuffer()))
    }
    return readFigFile(file, { populate: 'first-page', signal })
  }

  return null
}
