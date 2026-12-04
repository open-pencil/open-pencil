import type { Page } from '@playwright/test'

interface QuadrantImage {
  width: number
  height: number
  type: 'image/png' | 'image/jpeg'
  /** An Exif orientation written into a JPEG right after its start marker. */
  orientation?: number
}

/**
 * Stores an image of four coloured quadrants, red, blue, teal and yellow in reading order, and
 * 128 placeholders beside it that switch on the large-document preview policy without a binary
 * fixture in Git. Returns the image's hash.
 */
async function storeQuadrantImage(page: Page, image: QuadrantImage): Promise<string> {
  return page.evaluate(async ({ width, height, type, orientation }) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor unavailable')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image fixture canvas unavailable')
    for (const [index, color] of ['#ef4444', '#3b82f6', '#14b8a6', '#facc15'].entries()) {
      context.fillStyle = color
      context.fillRect(
        (index % 2) * (width / 2),
        Math.floor(index / 2) * (height / 2),
        width / 2,
        height / 2
      )
    }
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error('Image encoding failed'))),
        type,
        0.95
      )
    })
    let bytes = new Uint8Array(await blob.arrayBuffer())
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
    const hash = store.storeImage(bytes)
    for (let i = 0; i < 128; i++) store.graph.images.set(`unused-preview-fixture-${i}`, bytes)
    return hash
  }, image)
}

function showAtHalfZoom(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor unavailable')
    store.state.zoom = 0.5
    store.state.panX = 0
    store.state.panY = 0
    store.requestRender()
  })
}

export async function createImagePreviewScene(page: Page) {
  const hash = await storeQuadrantImage(page, { width: 512, height: 256, type: 'image/png' })
  await page.evaluate((hash) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor unavailable')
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
      store.graph.createNode('RECTANGLE', store.state.currentPageId, {
        name: `${imageScaleMode} preview`,
        x: 80 + index * 360,
        y: 80,
        width: 256,
        height: 256,
        fills: [paint],
        strokes: [{ ...paint, weight: 12, align: 'OUTSIDE' }]
      })
    }
  }, hash)
  await showAtHalfZoom(page)
}

/**
 * A JPEG stored landscape and turned a quarter by Exif orientation 6, large enough that its
 * preview decodes at a reduced size.
 */
export async function createRotatedJpegPreviewScene(page: Page) {
  const hash = await storeQuadrantImage(page, {
    width: 2048,
    height: 1024,
    type: 'image/jpeg',
    orientation: 6
  })
  await page.evaluate((hash) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor unavailable')
    store.graph.createNode('RECTANGLE', store.state.currentPageId, {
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
  }, hash)
  await showAtHalfZoom(page)
}

export async function imagePreviewState(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const renderer = store?.canvasRenderers.find((value) => value.tracksSceneSettlement)
    if (!renderer || !store) throw new Error('Scene renderer unavailable')
    return {
      enabled: renderer.viewportImageRendering,
      idle: renderer.images.previews.idle,
      keys: [...renderer.images.cache.entries()].map(([key]) => key),
      weight: renderer.images.cache.weight,
      originals: store.graph.images.size
    }
  })
}
