/** Chromium refuses to read 2 GiB of a file in one call, so a file is read this much at a time. */
const FILE_PIECE_BYTES = 64 * 1024 * 1024

export class FigFileTooLargeError extends Error {
  override name = 'FigFileTooLargeError'

  constructor(
    readonly size: number,
    options?: ErrorOptions
  ) {
    super(`The file is too large to fit in memory: ${size} bytes`, options)
  }
}

function allocateFileBytes(size: number): Uint8Array<ArrayBuffer> {
  try {
    return new Uint8Array(size)
  } catch (cause) {
    throw new FigFileTooLargeError(size, { cause })
  }
}

/** A copy of `view` in a buffer of its own. */
export function copyFileBytes(view: Uint8Array): ArrayBuffer {
  const bytes = allocateFileBytes(view.byteLength)
  bytes.set(view)
  return bytes.buffer
}

export async function readFileBytes(
  file: File,
  signal?: AbortSignal,
  pieceBytes = FILE_PIECE_BYTES
): Promise<ArrayBuffer> {
  const bytes = allocateFileBytes(file.size)
  for (let start = 0; start < bytes.byteLength; start += pieceBytes) {
    const piece = await file.slice(start, start + pieceBytes).arrayBuffer()
    signal?.throwIfAborted()
    bytes.set(new Uint8Array(piece), start)
  }
  return bytes.buffer
}
