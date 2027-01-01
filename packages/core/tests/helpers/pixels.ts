import type { CanvasKit, Image, Surface } from '@open-pencil/canvaskit'
import type { SkiaRenderer } from '@open-pencil/core/canvas'
import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

/** Unpremultiplied sRGB pixels, four bytes each, row by row. */
export interface Pixels {
  width: number
  height: number
  data: Uint8Array
  /** The red, green, blue, and alpha of the pixel that holds `x`, `y`. */
  at(x: number, y: number): number[]
}

/** Every pixel of `image`, which stays the caller's to delete. */
export function imagePixels(ck: CanvasKit, image: Image): Pixels {
  const width = image.width()
  const height = image.height()
  const data = image.readPixels(0, 0, {
    width,
    height,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB
  })
  if (!(data instanceof Uint8Array)) throw new TypeError('expected 8-bit pixels')
  return {
    width,
    height,
    data,
    at(x, y) {
      const [column, row] = [Math.trunc(x), Math.trunc(y)]
      if (column < 0 || row < 0 || column >= width || row >= height) {
        throw new RangeError(`no pixel at ${x}, ${y} in ${width} × ${height}`)
      }
      const offset = (row * width + column) * 4
      return Array.from(data.subarray(offset, offset + 4))
    }
  }
}

/** What is drawn on `surface` so far. */
export function surfacePixels(ck: CanvasKit, surface: Surface): Pixels {
  surface.flush()
  const image = surface.makeImageSnapshot()
  try {
    return imagePixels(ck, image)
  } finally {
    image.delete()
  }
}

/** The pixels of an encoded image, failing the test when there is none or it does not decode. */
export function decodePNG(ck: CanvasKit, png: Uint8Array | null): Pixels {
  const image = expectDefined(ck.MakeImageFromEncoded(expectDefined(png, 'png')), 'decoded image')
  try {
    return imagePixels(ck, image)
  } finally {
    image.delete()
  }
}

/** The pixels of a 1× PNG export of the layers `nodeIds`. */
export function exportedPixels(
  ck: CanvasKit,
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string,
  nodeIds: string[],
  options: { scale?: number; trimTransparent?: boolean } = {}
): Pixels {
  return decodePNG(
    ck,
    renderNodesToImage(ck, renderer, graph, pageId, nodeIds, {
      scale: 1,
      format: 'PNG',
      ...options
    })
  )
}
