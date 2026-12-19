import type { Font } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { transformedRectBounds, visualBoundsToRect } from '@open-pencil/scene-graph/geometry'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'

import type { RotationPreview } from '#core/geometry'

import { LabelCache } from './cache'
import {
  labelLayout,
  labelViewport,
  type LabelKind,
  type LabelLayout,
  type LabelTextMetrics
} from './layout'
import { measureGlyphWidth } from './paragraphs'
import type { PlacedTitleName } from './title/hits'
import { frameLabelPlacement, labelLocalPoint, labelTransform } from './transform'

export interface LabelHitOptions {
  preview?: RotationPreview | null
  viewport?: Parameters<LabelCache['getSections']>[1]
  measure?: (node: SceneNode, layout: LabelLayout) => LabelTextMetrics | null
  /**
   * Hit a locked layer's name too. In Figma a click or double-click on a locked layer's name passes
   * through it, and a right-click selects the locked layer.
   */
  locked?: boolean
  /**
   * Where a frame's or component's title drew its name, null when it shows none, and undefined
   * for one not drawn yet, whose name starts the title.
   */
  nameOf?: (nodeId: string) => PlacedTitleName | null | undefined
}

function hitLabel(
  node: SceneNode,
  graph: SceneGraph,
  kind: LabelKind,
  inside: boolean,
  canvasX: number,
  canvasY: number,
  zoom: number,
  font: Font,
  options: LabelHitOptions
): SceneNode | null {
  const placement =
    kind === 'frame'
      ? frameLabelPlacement(node, graph, options.preview)
      : { ...labelTransform(node, graph, options.preview), width: node.width }
  const name = kind === 'section' ? undefined : options.nameOf?.(node.id)
  if (name === null) return null
  const width = name?.maxWidth ?? placement.width * zoom
  const widest = labelLayout(kind, width, inside)
  if (!widest) return null
  const point = labelLocalPoint(placement, zoom, { x: canvasX, y: canvasY })
  if (!point) return null
  point.x -= name?.x ?? 0
  if (!withinRow(point, widest, width)) return null
  const metrics = options.measure
    ? options.measure(node, widest)
    : { width: measureGlyphWidth(font, node.name), height: widest.fontSize }
  const layout = metrics && labelLayout(kind, width, inside, metrics)
  return layout && rectContains(layout.bounds, point) ? node : null
}

/** Whether a point can be on a label at all, checked before its text is measured. */
function withinRow(point: Vector, { kind, bounds }: LabelLayout, width: number): boolean {
  if (point.x < 0 || point.x > width || point.y < bounds.y) return false
  return kind !== 'section' || point.y <= bounds.y + bounds.height
}

function catalog(graph: SceneGraph, pageId: string, existing?: LabelCache): LabelCache {
  if (existing) return existing
  const cache = new LabelCache()
  cache.update(graph, pageId, 0)
  return cache
}

function catalogHitTest(kind: 'section' | 'component' | 'frame') {
  return function hitTest(
    graph: SceneGraph,
    canvasX: number,
    canvasY: number,
    zoom: number,
    pageId: string,
    font: Font | null,
    labelCache?: LabelCache,
    options: LabelHitOptions = {}
  ): SceneNode | null {
    if (!font) return null
    const cache = catalog(graph, pageId, labelCache)
    const viewport = options.viewport ? labelViewport(options.viewport, zoom) : undefined
    let candidates: Array<{ nodeId: string; inside: boolean }>
    if (kind === 'section') {
      const sections = viewport
        ? cache
            .getSections(graph, viewport, options.preview)
            .map(({ node, nested }) => ({ nodeId: node.id, nested }))
        : cache.getAllSections()
      candidates = sections.map(({ nodeId, nested }) => ({ nodeId, inside: nested }))
    } else if (kind === 'frame') {
      const frames = viewport
        ? cache.getFrames(graph, viewport, options.preview).map(({ node }) => ({ nodeId: node.id }))
        : cache.getAllFrames()
      candidates = frames.map(({ nodeId }) => ({ nodeId, inside: false }))
    } else {
      const components = viewport
        ? cache
            .getComponents(graph, viewport, options.preview)
            .map(({ node }) => ({ nodeId: node.id }))
        : cache.getAllComponents()
      candidates = components.map(({ nodeId }) => ({ nodeId, inside: false }))
    }
    for (let i = candidates.length - 1; i >= 0; i--) {
      const candidate = candidates[i]
      const node = graph.getNode(candidate.nodeId)
      if (!node?.visible || (node.locked && !options.locked)) continue
      const hit = hitLabel(
        node,
        graph,
        kind,
        candidate.inside,
        canvasX,
        canvasY,
        zoom,
        font,
        options
      )
      if (hit) return hit
    }
    return null
  }
}
export const hitTestSectionTitle = catalogHitTest('section')

export const hitTestComponentLabel = catalogHitTest('component')

/**
 * The top-level frame whose name is under a point, selected or not: a frame on the page or in a
 * section shows its name, and clicking it selects the frame even when its body is a background.
 */
export const hitTestFrameTitle = catalogHitTest('frame')

/**
 * Where something drawn on a label is, such as a status dot or a title button: on the canvas
 * element, and in the label's own, maybe turned, pixel space.
 */
export interface LabelHitArea {
  /** The box around it on the canvas element, for a quick test. */
  rect: Rect
  /** It in its label's own pixel space, and the map from canvas-element pixels into it. */
  local: Rect
  inverse: Mat3
}

/** Where `local`, drawn in a label's space under `matrix`, is for hit testing; null if flat. */
export function labelHitArea(matrix: Mat3, local: Rect): LabelHitArea | null {
  const inverse = Matrix.invert(matrix)
  return (
    inverse && { rect: visualBoundsToRect(transformedRectBounds(matrix, local)), local, inverse }
  )
}

/** Whether `point` is in `rect`, its edges included. */
export function rectContains({ x, y, width, height }: Rect, point: Vector): boolean {
  return point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height
}

/**
 * The topmost of `placed` under a point, in canvas-element pixels; the last drawn is on top. A
 * turned label's parts are turned too, so the point is read in their own space, not by the boxes
 * around them, which overlap their neighbours'.
 */
export function labelAreaAt<T extends LabelHitArea>(
  placed: readonly T[],
  x: number,
  y: number
): T | null {
  return (
    placed.findLast(({ rect, local, inverse }) => {
      if (!rectContains(rect, { x, y })) return false
      return rectContains(local, Matrix.mapPoint(inverse, { x, y }))
    }) ?? null
  )
}
