import type { ImagePreviewDecoder } from '@open-pencil/core/canvas'
import { imageHeader } from '@open-pencil/scene-graph/images'
import type { Size } from '@open-pencil/scene-graph/primitives'

/**
 * WebP keeps transparency at a fraction of PNG's size and encoding time for photos; browsers
 * that cannot encode it hand back PNG instead.
 */
const PREVIEW_ENCODING = { type: 'image/webp', quality: 0.9 } as const

/** Exif orientations 5–8 turn the stored image a quarter, so it shows with its sides swapped. */
const FIRST_QUARTER_TURN_ORIENTATION = 5

/** Where a preview comes from: decoded pixels, and the size the source is shown at. */
interface PreviewSource {
  image: CanvasImageSource
  shown: Size
  close: () => void
}

/** The size `size` is drawn at with its longer side at most `edge`. */
function fitEdge({ width, height }: Size, edge: number): Size {
  const scale = Math.min(1, edge / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  }
}

interface StoredJpeg extends Size {
  /** Whether Exif turns it a quarter, so it shows with its sides swapped. */
  quarterTurn: boolean
}

/** A JPEG's stored size and orientation, read from its header; null for other images. */
function storedJpeg(source: Uint8Array): StoredJpeg | null {
  const header = imageHeader(source)
  if (header?.type !== 'image/jpeg') return null
  const quarterTurn = (header.orientation ?? 1) >= FIRST_QUARTER_TURN_ORIENTATION
  return { width: header.width, height: header.height, quarterTurn }
}

async function decodeWhole(data: Uint8Array<ArrayBuffer>): Promise<PreviewSource> {
  const bitmap = await createImageBitmap(new Blob([data]))
  return {
    image: bitmap,
    shown: { width: bitmap.width, height: bitmap.height },
    close: () => bitmap.close()
  }
}

/**
 * Decodes a JPEG at the size its preview needs rather than whole: Chromium's decoder scales by
 * eighths while it decodes, so a 128 px preview of an 11-megapixel photo decodes 1/64 of its
 * pixels. The size asked is the stored one; the frame turns by the Exif orientation itself.
 * Null when the decoder decoded at full size anyway, as WebKit's does.
 */
async function decodeJpegScaled(
  Decoder: typeof ImageDecoder,
  data: Uint8Array<ArrayBuffer>,
  stored: StoredJpeg,
  edge: number
): Promise<PreviewSource | null> {
  const desired = fitEdge(stored, edge)
  const decoder = new Decoder({
    data,
    type: 'image/jpeg',
    desiredWidth: desired.width,
    desiredHeight: desired.height
  })
  try {
    const { image } = await decoder.decode()
    // By area, since an engine may report the frame turned.
    if (image.codedWidth * image.codedHeight >= stored.width * stored.height) {
      image.close()
      return null
    }
    const shown = stored.quarterTurn
      ? { width: stored.height, height: stored.width }
      : { width: stored.width, height: stored.height }
    return { image, shown, close: () => image.close() }
  } finally {
    decoder.close()
  }
}

/** WebCodecs' image decoder, which `lib.dom` declares but Safari 16.4 lacks. */
function imageDecoderOf(scope: { ImageDecoder?: typeof ImageDecoder }) {
  return scope.ImageDecoder
}

/** Serialize native browser decodes outside the CanvasKit heap without detaching graph bytes. */
export function createImagePreviewDecoder(): ImagePreviewDecoder {
  let disposed = false
  const Decoder = imageDecoderOf(globalThis)
  // Learnt from the first JPEG: an engine whose decoder ignores the size asked decodes whole.
  let scaledJpegDecodes = Decoder !== undefined
  function assertActive() {
    if (disposed) throw new Error('Image preview stopped')
  }

  async function decodeSource(data: Uint8Array<ArrayBuffer>, edge: number) {
    const stored = Decoder && scaledJpegDecodes ? storedJpeg(data) : null
    if (Decoder && stored && Math.max(stored.width, stored.height) > edge) {
      let scaled: PreviewSource | null
      try {
        scaled = await decodeJpegScaled(Decoder, data, stored, edge)
      } catch {
        // Having the decoder is no promise it reads every JPEG; this one decodes whole.
        return decodeWhole(data)
      }
      if (scaled) return scaled
      scaledJpegDecodes = false
    }
    return decodeWhole(data)
  }

  return {
    async decode(source, edge) {
      assertActive()
      const data =
        source.buffer instanceof ArrayBuffer
          ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
          : source.slice()
      const { image, shown, close } = await decodeSource(data, edge)
      try {
        assertActive()
        const size = fitEdge(shown, edge)
        const canvas = new OffscreenCanvas(size.width, size.height)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Image preview canvas unavailable')
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        const bytes = new Uint8Array(
          await (await canvas.convertToBlob(PREVIEW_ENCODING)).arrayBuffer()
        )
        assertActive()
        return { bytes, originalWidth: shown.width, originalHeight: shown.height }
      } finally {
        close()
      }
    },
    destroy() {
      disposed = true
    }
  }
}
