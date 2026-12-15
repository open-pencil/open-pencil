import type { RasterPixels } from '@open-pencil/core/io/formats/raster'

/**
 * Puts `pixels` on `canvas`, sized to them, in the color space they are in. A canvas keeps the
 * color space of its first context, so pixels in another space need a new canvas.
 */
export function paintThumbnail(canvas: HTMLCanvasElement, pixels: RasterPixels): void {
  const { width, height, data, colorSpace } = pixels
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { colorSpace })
  if (!context) return
  context.putImageData(
    new ImageData(new Uint8ClampedArray(data), width, height, { colorSpace }),
    0,
    0
  )
}
