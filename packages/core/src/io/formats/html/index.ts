import { filename } from 'pathe/utils'

import {
  deckDocument,
  exportHTMLBundle,
  isWholeDeck,
  sceneNodesToDesignDocument,
  type DesignDocument,
  type LottieFileSource
} from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { lottieFileSource } from '#core/io/formats/lottie/files'
import type { SVGBooleanOutlines } from '#core/io/formats/svg/boolean/outline'
import { withCanvasOutlines } from '#core/io/formats/svg/canvas-outlines'
import type { ExportAsset, HTMLExportOptions } from '#core/io/types'
import { exportWebFontFaceAssets } from '#core/text/web-font/assets'

import { drawingServices } from './vectors'

/**
 * The layers as one document, which keeps the tokens they reference for its stylesheet. A deck's
 * whole page, as a standalone page, is the page that presents it, a slide at a time.
 */
function designDocument(
  graph: SceneGraph,
  nodeIds: string[],
  booleanOutlines: SVGBooleanOutlines | undefined,
  lottieFile: LottieFileSource | undefined,
  standalone: boolean
): DesignDocument {
  const services = { ...drawingServices(booleanOutlines), lottieFile }
  const pageId = nodeIds[0]
    ? graph.closest(nodeIds[0], (node) => node.type === 'CANVAS')?.id
    : undefined
  const deck =
    standalone && pageId && isWholeDeck(graph, pageId, nodeIds)
      ? deckDocument(graph, pageId, services)
      : null
  return deck ?? sceneNodesToDesignDocument(graph, nodeIds, services)
}

/** `card.html` keeps its external files in `card.assets/` next to it, whatever the path style. */
function assetBasePath(fileName: string | undefined): string {
  const name = fileName && filename(fileName)
  return `${name || 'export'}.assets`
}

export async function renderNodesToHTML(
  graph: SceneGraph,
  nodeIds: string[],
  options: HTMLExportOptions = {},
  fileName?: string
): Promise<{ html: string; assets: ExportAsset[] }> {
  const lottieFile = await lottieFileSource(graph, nodeIds)
  const design = await withCanvasOutlines(
    graph,
    nodeIds,
    async ({ booleanOutlines }) =>
      designDocument(graph, nodeIds, booleanOutlines, lottieFile, options.html === 'standalone'),
    { textStrokes: false, layerPictures: false }
  )
  const bundle = await exportHTMLBundle(design, {
    html: options.html,
    style: options.style,
    assets: options.assets,
    fonts:
      options.fonts === 'assets'
        ? async (fonts, basePath) =>
            (await exportWebFontFaceAssets({ fonts, assetBasePath: basePath })).assets
        : 'none',
    assetBasePath: assetBasePath(fileName)
  })
  const page = bundle.files.find((file) => file.path === bundle.entrypoint)
  if (typeof page?.content !== 'string') throw new Error('HTML export produced no page')
  return { html: page.content, assets: bundle.files.filter((file) => file !== page) }
}
