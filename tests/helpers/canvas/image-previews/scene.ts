import type { SceneGraph } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'

interface QuadrantImage {
  width: number
  height: number
  type: 'image/png' | 'image/jpeg'
  /** An Exif orientation written into a JPEG right after its start marker. */
  orientation?: number
  /** Copies stored under other keys, so the document crosses a preview threshold. */
  copies?: number
}

const COPIES_OVER_IMAGE_COUNT = 128

/**
 * Stores an image of four coloured quadrants, red, blue, teal and yellow in reading order, and
 * copies of it beside it that switch on the large-document preview policy without a binary
 * fixture in Git. Returns the image's hash.
 */
async function storeQuadrantImage(
  graph: SceneGraph,
  { width, height, type, orientation, copies = COPIES_OVER_IMAGE_COUNT }: QuadrantImage
): Promise<string> {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image fixture canvas unavailable')
  for (const [index, color] of ['#ef4444', '#3b82f6', '#14b8a6', '#facc15'].entries()) {
    context.fillStyle = color
    const x = (index % 2) * (width / 2)
    const y = Math.floor(index / 2) * (height / 2)
    context.fillRect(x, y, width / 2, height / 2)
  }
  let bytes = new Uint8Array(
    await (await canvas.convertToBlob({ type, quality: 0.95 })).arrayBuffer()
  )
  if (orientation !== undefined) {
    // An APP1 Exif segment: big-endian, one entry, Orientation.
    const exif = [
      0xff,
      0xe1,
      0x00,
      0x22,
      0x45,
      0x78,
      0x69,
      0x66,
      0x00,
      0x00,
      0x4d,
      0x4d,
      0x00,
      0x2a,
      0x00,
      0x00,
      0x00,
      0x08,
      0x00,
      0x01,
      0x01,
      0x12,
      0x00,
      0x03,
      0x00,
      0x00,
      0x00,
      0x01,
      0x00,
      orientation,
      0x00,
      0x00,
      0x00,
      0x00,
      0x00,
      0x00
    ]
    bytes = new Uint8Array([...bytes.subarray(0, 2), ...exif, ...bytes.subarray(2)])
  }
  const hash = computeImageHash(bytes)
  graph.images.set(hash, bytes)
  for (let i = 0; i < copies; i++) graph.images.set(`unused-preview-fixture-${i}`, bytes)
  return hash
}

/** One layer per image scale mode, each filled and outlined with the same image. */
export async function createImagePreviewScene(graph: SceneGraph, pageId: string) {
  const hash = await storeQuadrantImage(graph, { width: 512, height: 256, type: 'image/png' })
  for (const [index, imageScaleMode] of (['FILL', 'FIT', 'TILE', 'CROP'] as const).entries()) {
    const paint = {
      type: 'IMAGE' as const,
      imageHash: hash,
      imageScaleMode,
      color: { r: 0, g: 0, b: 0, a: 1 },
      visible: true,
      opacity: 1,
      imageTransform:
        imageScaleMode === 'CROP' ? { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 } : undefined
    }
    graph.createNode('RECTANGLE', pageId, {
      name: `${imageScaleMode} preview`,
      x: 80 + index * 360,
      y: 80,
      width: 256,
      height: 256,
      fills: [paint],
      strokes: [{ ...paint, weight: 12, align: 'OUTSIDE' }]
    })
  }
}

/**
 * A JPEG stored landscape and turned a quarter by Exif orientation 6, large enough that its
 * preview decodes at a reduced size.
 */
export async function createRotatedJpegPreviewScene(graph: SceneGraph, pageId: string) {
  const hash = await storeQuadrantImage(graph, {
    width: 2048,
    height: 1024,
    type: 'image/jpeg',
    orientation: 6
  })
  graph.createNode('RECTANGLE', pageId, {
    name: 'Rotated JPEG preview',
    x: 80,
    y: 80,
    width: 256,
    height: 512,
    fills: [
      {
        type: 'IMAGE',
        imageHash: hash,
        imageScaleMode: 'FILL',
        color: { r: 0, g: 0, b: 0, a: 1 },
        visible: true,
        opacity: 1
      }
    ]
  })
}

/**
 * Five flat 4096 px squares: 320 MB once decoded, yet far under the image count and encoded
 * byte thresholds, so only the decoded size turns previews on.
 */
export async function createDecodedSizePreviewScene(graph: SceneGraph, pageId: string) {
  const hash = await storeQuadrantImage(graph, {
    width: 4096,
    height: 4096,
    type: 'image/png',
    copies: 4
  })
  graph.createNode('RECTANGLE', pageId, {
    name: 'Decoded size preview',
    x: 80,
    y: 80,
    width: 512,
    height: 512,
    fills: [
      {
        type: 'IMAGE',
        imageHash: hash,
        imageScaleMode: 'FILL',
        color: { r: 0, g: 0, b: 0, a: 1 },
        visible: true,
        opacity: 1
      }
    ]
  })
}
