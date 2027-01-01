import type { PDFDocument } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import type { SkiaRenderer } from '#core/canvas'
import { drawingExport } from '#core/canvas/images/exporting'
import { drawAtDetail } from '#core/canvas/images/sampling'
import type { ExportPicture } from '#core/canvas/images/state'
import { withExportPatternTiles } from '#core/canvas/patterns/tiles'
import { layerPicture, needsPicture } from '#core/io/formats/raster/layer-picture'
import { exportBounds, prepareSelectionRenderGraph } from '#core/io/formats/raster/render'
import { extractExportGraph } from '#core/io/subgraph'

import type { PDFPageSpec } from './plan'

/**
 * Resolution, in dots per inch of the page, of what PDF cannot draw as vectors and Skia draws as
 * an image: blurs, shadows, noise, and shader fills. Twice the page's own 72 points per inch.
 */
export const PDF_RASTER_DPI = 144
const POINTS_PER_INCH = 72
const PDF_RASTER_PIXELS_PER_POINT = PDF_RASTER_DPI / POINTS_PER_INCH

export interface PDFExportOptions {
  title?: string
}

export interface PDFExportResult {
  data: Uint8Array
  /** The pages written, in order. Pages with nothing visible are skipped. */
  pages: Array<{ label?: string; width: number; height: number }>
}

/**
 * A PDF with one page per spec, each sized to what its layers draw, drawn by the renderer as the
 * canvas draws them: text in its embedded fonts, searchable, and everything else as vectors where
 * PDF has them. Null when no page has anything visible. The renderer must have the pages' fonts
 * and layout ready, as `exportPDFDocument` prepares them.
 */
export function renderPagesToPDF(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  specs: readonly PDFPageSpec[],
  options: PDFExportOptions = {}
): PDFExportResult | null {
  const doc = new renderer.ck.PDFDocument(options.title ?? '', 'OpenPencil', PDF_RASTER_DPI)
  try {
    const pages = renderer.withoutTextEdit(() =>
      drawingExport(renderer.images, null, () =>
        drawAtDetail(renderer, PDF_RASTER_PIXELS_PER_POINT, () =>
          specs.flatMap((spec) => drawPage(doc, renderer, graph, spec) ?? [])
        )
      )
    )
    if (pages.length === 0) {
      doc.abort()
      return null
    }
    const data = doc.close()
    // Null only for a document closed or aborted before, which this one is not.
    if (!data) throw new Error('The PDF document was closed before its pages were written')
    return { data, pages }
  } finally {
    doc.delete()
  }
}

/**
 * Pictures of the layers seen in perspective or drawn by depth, by their id in `exportGraph`.
 * Skia's PDF gives a stroke in perspective one width and an image one color, so these layers are
 * drawn to pixels.
 */
function picturesIn3d(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  exportGraph: SceneGraph,
  pageId: string,
  nodeIds: readonly string[]
): Map<string, ExportPicture> {
  const pictures = new Map<string, ExportPicture>()
  if (!graph.hasTiltedLayers()) return pictures
  const visit = (layer: SceneNode, exported: string | null) => {
    // Empty frames stand in for what holds an exported layer, and are drawn as that layer.
    const own = exported ?? nodeIds.find((id) => exportGraph.isWithin(id, layer.id))
    if (!layer.visible || !own) return
    const within = exported || own === layer.id ? layer.id : null
    if (!needsPicture(exportGraph, layer)) {
      for (const child of exportGraph.getChildren(layer.id)) visit(child, within)
      return
    }
    const source = graph.getNode(within ?? own)
    const picture = source && layerPicture(renderer, graph, source, graph.documentColorSpace)
    const image = picture && renderer.ck.MakeImageFromEncoded(picture.data)
    if (image) pictures.set(layer.id, { image, bounds: picture.bounds })
  }
  for (const layer of exportGraph.getChildren(pageId)) visit(layer, null)
  return pictures
}

/** Draws the spec's layers on a page of their own, as PNG export draws them. */
function drawPage(
  doc: PDFDocument,
  renderer: SkiaRenderer,
  graph: SceneGraph,
  spec: PDFPageSpec
): PDFExportResult['pages'][number] | null {
  const bounds = exportBounds(graph, spec.nodeIds)
  if (!bounds) return null
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  if (width <= 0 || height <= 0) return null

  // Layers draw by themselves, without the page behind them, clipped by the frames around them.
  const { graph: exportGraph, pageId } = extractExportGraph(graph, {
    scope: 'selection',
    nodeIds: spec.nodeIds
  })
  if (!pageId) return null
  prepareSelectionRenderGraph(graph, exportGraph, pageId, spec.nodeIds)

  const pictures = picturesIn3d(renderer, graph, exportGraph, pageId, spec.nodeIds)
  const canvas = doc.beginPage(width, height)
  if (!canvas) throw new Error('The PDF document was closed before its pages were drawn')
  canvas.translate(-bounds.minX, -bounds.minY)
  const target = { canvas, rasterPixelsPerDeviceUnit: PDF_RASTER_PIXELS_PER_POINT, pictures }
  try {
    withExportPatternTiles(renderer, exportGraph, () =>
      drawingExport(renderer.images, target, () =>
        renderer.renderSceneToCanvas(canvas, exportGraph, pageId)
      )
    )
  } finally {
    for (const { image } of pictures.values()) image.delete()
  }
  doc.endPage()
  return { label: spec.label, width, height }
}
