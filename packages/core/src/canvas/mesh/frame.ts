import type { CanvasKit } from '@open-pencil/canvaskit'
import type { MeshGradient } from '@open-pencil/scene-graph/mesh'
import { stillFrameEncoding } from '@open-pencil/scene-graph/paints'
import type { Size } from '@open-pencil/scene-graph/primitives'

import { drawMesh } from './fill'

/**
 * The still frame a mesh paint keeps as its image, which Figma and formats that only read images
 * show: `mesh` drawn at `pixels`, encoded as `stillFrameEncoding` picks. Null when CanvasKit
 * cannot make the surface or the encoding.
 */
export function drawMeshFrame(ck: CanvasKit, mesh: MeshGradient, pixels: Size): Uint8Array | null {
  const surface = ck.MakeSurface(pixels.width, pixels.height)
  if (!surface) return null
  try {
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    drawMesh(ck, canvas, mesh, pixels.width, pixels.height)
    surface.flush()
    const image = surface.makeImageSnapshot()
    try {
      const rgba = image.readPixels(0, 0, {
        width: pixels.width,
        height: pixels.height,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      })
      if (!rgba) return null
      const { type, quality } = stillFrameEncoding(rgba)
      const format = type === 'image/png' ? ck.ImageFormat.PNG : ck.ImageFormat.JPEG
      const bytes = image.encodeToBytes(format, Math.round((quality ?? 1) * 100))
      return bytes ? new Uint8Array(bytes) : null
    } finally {
      image.delete()
    }
  } finally {
    surface.delete()
  }
}
