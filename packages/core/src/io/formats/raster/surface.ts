import type { Canvas, CanvasKit, Surface } from '@open-pencil/canvaskit'
import type { ColorProfile, SceneGraph } from '@open-pencil/scene-graph'
import Matrix from '@open-pencil/scene-graph/matrix'

import type { SkiaRenderer } from '#core/canvas'
import { drawingExport } from '#core/canvas/images/exporting'
import { drawAtDetail, smallestSingularValue } from '#core/canvas/images/sampling'
import type { SupersampledOutput } from '#core/canvas/images/state'
import { withExportPatternTiles } from '#core/canvas/patterns/tiles'
import { documentImageInfo, skColorSpace } from '#core/canvas/renderer/colors'
import type { RenderOverlays } from '#core/canvas/renderer/types'

import { ckImageFormat, type RGBAImage } from './pixels'
import type { ExportFormat } from './render'
import { drawWithSharedClip } from './shared-clip'

/**
 * The most pixels a raster export holds: 8192 by 8192, 256 MB of RGBA. Larger images would
 * exhaust the renderer's memory, so they are refused rather than attempted.
 */
export const MAX_RASTER_PIXELS = 8192 * 8192

/** Images up to this size are drawn at twice their size and scaled down, for smoother edges. */
const SUPERSAMPLE = 2

/** Why an image of `width` by `height` pixels is too big to export, or null when it is not. */
export function oversizedRaster(width: number, height: number): string | null {
  if (width * height <= MAX_RASTER_PIXELS) return null
  return `An image can hold at most ${MAX_RASTER_PIXELS} pixels; this one would be ${width} by ${height}`
}

/** What a raster module draws: a page of `graph`, placed on the image by `setup`. */
export interface RasterTarget {
  graph: SceneGraph
  pageId: string
  width: number
  height: number
  setup: (canvas: Canvas) => void
  /** A static layer exported alone over transparency, without any clipping ancestors. */
  isolatedRoot?: string
  /** The profile the image is in; the document's own unless given. */
  colorSpace?: ColorProfile
  /** What the canvas draws over the document, such as the layers a timeline animates. */
  overlays?: RenderOverlays
}

export interface RasterEncoding {
  format: ExportFormat
  quality: number
  trimTransparent?: boolean
}

/** Unpremultiplied RGBA pixels in `colorSpace`, row-major with no padding. */
export interface RasterPixels extends RGBAImage {
  colorSpace: ColorProfile
}

/** Draws `target` and encodes it as `encoding` says; for the raster modules here. */
export function renderToBytes(
  ck: CanvasKit,
  renderer: SkiaRenderer,
  target: RasterTarget,
  encoding: RasterEncoding
): Uint8Array<ArrayBuffer> | null {
  return drawRaster(ck, renderer, target, (surface) =>
    encodeSurface(ck, surface, target.width, target.height, encoding)
  )
}

/** Draws `target` and reads its pixels back without encoding them, to show them as they are. */
export function renderToPixels(
  ck: CanvasKit,
  renderer: SkiaRenderer,
  target: RasterTarget
): RasterPixels | null {
  const { width, height } = target
  const colorSpace = target.colorSpace ?? target.graph.documentColorSpace
  return drawRaster(ck, renderer, target, (surface) =>
    readSurfacePixels(ck, surface, width, height, colorSpace)
  )
}

/** The pixels `surface` holds, unpremultiplied and in `colorSpace`; null when they cannot be read. */
export function readSurfacePixels(
  ck: CanvasKit,
  surface: Surface,
  width: number,
  height: number,
  colorSpace: ColorProfile
): RasterPixels | null {
  const data = surface.getCanvas().readPixels(0, 0, {
    alphaType: ck.AlphaType.Unpremul,
    colorType: ck.ColorType.RGBA_8888,
    colorSpace: skColorSpace(ck, colorSpace),
    width,
    height
  })
  // RGBA_8888 always reads back as bytes.
  return data instanceof Uint8Array ? { width, height, data, colorSpace } : null
}

function supersampledOutput(canvas: Canvas, renderScale: number): SupersampledOutput {
  const outputFromRender = Matrix.scaled(1 / renderScale, 1 / renderScale)
  return {
    outputFromWorld: Matrix.multiply(outputFromRender, canvas.getTotalMatrix()),
    renderScale
  }
}

/**
 * Draws `target` onto a fresh raster surface, supersampled when it is small enough, and hands
 * `read` the surface scaled down to the target's size; null when a surface cannot be made.
 */
function drawRaster<T>(
  ck: CanvasKit,
  renderer: SkiaRenderer,
  target: RasterTarget,
  read: (surface: Surface) => T | null
): T | null {
  const { graph, pageId, width, height, setup, overlays } = target
  const oversized = oversizedRaster(width, height)
  if (oversized) throw new RangeError(oversized)
  const renderScale =
    width * height * SUPERSAMPLE * SUPERSAMPLE <= MAX_RASTER_PIXELS ? SUPERSAMPLE : 1
  const renderWidth = width * renderScale
  const renderHeight = height * renderScale
  // The document's color space, as Figma exports a document: its colors blend in it, and the
  // image is tagged with it.
  const profile = graph.documentColorSpace
  const pixels = ck.Malloc(Uint8Array, renderWidth * renderHeight * 4)
  const surface = ck.MakeRasterDirectSurface(
    documentImageInfo(ck, profile, renderWidth, renderHeight),
    pixels,
    renderWidth * 4
  )
  if (!surface) {
    ck.Free(pixels)
    return null
  }

  const drawnFor = renderer.images.supersampledOutput
  // Skia's legacy blitters draw a faded layer back with their own rounding, darker by up to a
  // level per nested layer; through the raster pipeline each layer rounds once.
  ck.setForceRasterPipelineBlitter(true)
  try {
    const canvas = surface.getCanvas()
    canvas.scale(renderScale, renderScale)
    setup(canvas)
    const output = supersampledOutput(canvas, renderScale)
    renderer.images.supersampledOutput = renderScale > 1 ? output : null
    drawAtDetail(renderer, smallestSingularValue(output.outputFromWorld), () =>
      withExportPatternTiles(renderer, graph, () =>
        drawingExport(renderer.images, { canvas, rasterPixelsPerDeviceUnit: 1 }, () =>
          renderer.renderSceneToCanvas(canvas, graph, pageId, overlays)
        )
      )
    )
    surface.flush()

    const highResImage = surface.makeImageSnapshot()
    const downsamplePixels = ck.Malloc(Uint8Array, width * height * 4)
    // Colors blend in the document's profile; the image is converted into the one asked for.
    const downsampleSurface = ck.MakeRasterDirectSurface(
      documentImageInfo(ck, target.colorSpace ?? profile, width, height),
      downsamplePixels,
      width * 4
    )
    if (!downsampleSurface) {
      ck.Free(downsamplePixels)
      highResImage.delete()
      return null
    }
    try {
      const downsampleCanvas = downsampleSurface.getCanvas()
      downsampleCanvas.clear(ck.TRANSPARENT)
      const resolve = () =>
        downsampleCanvas.drawImageRectOptions(
          highResImage,
          ck.LTRBRect(0, 0, renderWidth, renderHeight),
          ck.LTRBRect(0, 0, width, height),
          ck.FilterMode.Linear,
          ck.MipmapMode.None,
          null
        )
      const root = target.isolatedRoot && graph.getNode(target.isolatedRoot)
      if (root && (target.colorSpace ?? profile) === profile) {
        drawWithSharedClip(renderer, downsampleCanvas, graph, root, output.outputFromWorld, resolve)
      } else resolve()
      downsampleSurface.flush()
      highResImage.delete()
      return read(downsampleSurface)
    } finally {
      downsampleSurface.dispose()
      ck.Free(downsamplePixels)
    }
  } finally {
    ck.setForceRasterPipelineBlitter(false)
    renderer.images.supersampledOutput = drawnFor
    surface.dispose()
    ck.Free(pixels)
  }
}

function encodeSurface(
  ck: CanvasKit,
  surface: Surface,
  width: number,
  height: number,
  { format, quality, trimTransparent = false }: RasterEncoding
): Uint8Array<ArrayBuffer> | null {
  const foundAlphaBounds = trimTransparent
    ? findAlphaBounds(ck, surface.getCanvas(), width, height)
    : null
  const alphaBounds =
    foundAlphaBounds && shouldTrimAlphaBounds(foundAlphaBounds, width, height)
      ? foundAlphaBounds
      : null
  const image = alphaBounds
    ? surface.makeImageSnapshot([
        alphaBounds.minX,
        alphaBounds.minY,
        alphaBounds.maxX,
        alphaBounds.maxY
      ])
    : surface.makeImageSnapshot()
  try {
    const encoded = image.encodeToBytes(ckImageFormat(ck, format), quality)
    return encoded ? new Uint8Array(encoded) : null
  } finally {
    image.delete()
  }
}

function findAlphaBounds(ck: CanvasKit, canvas: Canvas, width: number, height: number) {
  const pixels = canvas.readPixels(0, 0, {
    alphaType: ck.AlphaType.Unpremul,
    colorType: ck.ColorType.RGBA_8888,
    colorSpace: ck.ColorSpace.SRGB,
    width,
    height
  })
  if (!pixels) return null

  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y++) {
    const row = y * width * 4
    for (let x = 0; x < width; x++) {
      if (pixels[row + x * 4 + 3] === 0) continue
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x + 1)
      maxY = Math.max(maxY, y + 1)
    }
  }

  if (maxX < minX || maxY < minY) return null
  return { minX, minY, maxX, maxY }
}

const MIN_TRANSPARENT_TRIM_INSET = 2

function shouldTrimAlphaBounds(
  alphaBounds: NonNullable<ReturnType<typeof findAlphaBounds>>,
  width: number,
  height: number
): boolean {
  return (
    Math.max(
      alphaBounds.minX,
      alphaBounds.minY,
      width - alphaBounds.maxX,
      height - alphaBounds.maxY
    ) >= MIN_TRANSPARENT_TRIM_INSET
  )
}
