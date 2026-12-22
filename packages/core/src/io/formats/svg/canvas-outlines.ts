import type { Path } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { drawsStroke } from '@open-pencil/scene-graph/geometry'
import { svgPathSink } from '@open-pencil/scene-graph/paths'

import { makeBooleanOperationPath, windingRuleOf } from '#core/canvas/boolean'
import { pathBounds } from '#core/canvas/paths/network'
import { tracePath } from '#core/canvas/paths/verbs'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { isPathTextWithStrokeGeometry } from '#core/canvas/strokes/dispatch'
import { textStrokeOutline } from '#core/canvas/strokes/text'
import { headlessRenderer, withHeadlessExport } from '#core/io/formats/raster/headless'
import { round } from '#core/io/formats/svg/paths'

import type { SVGBooleanOutlines } from './boolean/outline'
import type { FillOutline } from './regions'
import type { SVGTextStrokes } from './strokes'

/** Outlines only the canvas can find; without a renderer an export gets neither. */
export interface SVGCanvasOutlines {
  booleanOutlines?: SVGBooleanOutlines
  textStrokes?: SVGTextStrokes
}

function strokesOwnText(node: SceneNode): boolean {
  return node.type === 'TEXT' && node.strokes.some((stroke) => drawsStroke(node, stroke))
}

/** Which outlines an export draws from. */
interface OutlineNeeds {
  /** False for one that writes text as text, for which no renderer needs to start. */
  textStrokes: boolean
}

function needsCanvas(graph: SceneGraph, nodeIds: readonly string[], needs: OutlineNeeds): boolean {
  return nodeIds.some((id) => {
    const node = graph.getNode(id)
    if (!node?.visible) return false
    return (
      node.type === 'BOOLEAN_OPERATION' ||
      (needs.textStrokes && strokesOwnText(node)) ||
      needsCanvas(graph, node.childIds, needs)
    )
  })
}

function outlineOf(r: SkiaRenderer, path: Path): FillOutline[] {
  const parts: string[] = []
  tracePath(
    r.ck,
    path,
    svgPathSink(parts, (value) => round(value))
  )
  const d = parts.join('')
  return d ? [{ d, windingRule: windingRuleOf(r, path) }] : []
}

/**
 * Runs `render` with the boolean operations under `nodeIds` combined and the strokes of their texts
 * outlined as the canvas draws them, starting a renderer only when `render` needs one. When none
 * can start, `render` gets no outlines.
 */
export async function withCanvasOutlines<T>(
  graph: SceneGraph,
  nodeIds: readonly string[],
  render: (outlines: SVGCanvasOutlines) => Promise<T>,
  needs: OutlineNeeds = { textStrokes: true }
): Promise<T> {
  if (!needsCanvas(graph, nodeIds, needs)) return render({})
  // Only a renderer that cannot start is passed over; what `render` throws is the export's own.
  const started = await headlessRenderer().catch(() => null)
  if (!started) return render({})
  return withHeadlessExport((renderer) =>
    render({
      booleanOutlines: (node) => {
        const path = makeBooleanOperationPath(renderer, node, graph)
        if (!path) return []
        try {
          return outlineOf(renderer, path)
        } finally {
          path.delete()
        }
      },
      textStrokes: (node, stroke) => {
        if (isPathTextWithStrokeGeometry(node)) return null
        const outline = textStrokeOutline(renderer, graph, node, stroke)
        const bounds = outline && pathBounds([outline.band])
        if (!outline || !bounds) return null
        const glyphs = outline.glyphs && outlineOf(renderer, outline.glyphs)
        return { band: outlineOf(renderer, outline.band), bounds, glyphs }
      }
    })
  )
}
