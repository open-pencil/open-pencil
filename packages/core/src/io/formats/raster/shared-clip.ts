import type { Canvas } from '@open-pencil/canvaskit'
import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import { nodeHasRadius } from '@open-pencil/scene-graph/corners'
import { transformedRectBounds } from '@open-pencil/scene-graph/geometry'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'

import type { SkiaRenderer } from '#core/canvas'
import { nodeHasVisibleFill } from '#core/canvas/boolean'
import { paintFills } from '#core/canvas/fills/paint'
import { subtreeRenderBounds } from '#core/geometry/render-bounds'

type Run = [from: number, to: number]

interface VectorCrop {
  run: Run
  node: SceneNode
  parent: Mat3
}

interface StackLayer {
  fill: SceneNode
  crops: VectorCrop[]
}

function plainLayer(node: SceneNode) {
  return (
    node.opacity === 1 &&
    (node.blendMode === 'NORMAL' || node.blendMode === 'PASS_THROUGH') &&
    !node.effects.length
  )
}

function solidPaint(fill: Fill) {
  return (
    !fill.visible || (fill.type === 'SOLID' && (!fill.blendMode || fill.blendMode === 'NORMAL'))
  )
}

/** Only solid paths can be sampled at a different scale without changing the paints. */
function vectorTree(graph: SceneGraph, node: SceneNode): boolean {
  if (!node.visible || node.internalOnly) return true
  if (!plainLayer(node) || (node.isMask && node.maskType !== 'VECTOR')) return false
  if (node.type === 'VECTOR') {
    return (
      !node.childIds.length &&
      (node.fillGeometry.length > 0 || node.strokeGeometry.length > 0) &&
      node.fills.every(solidPaint) &&
      !node.vectorNetwork?.regions.some((region) =>
        region.fills?.some((fill) => !solidPaint(fill))
      ) &&
      node.strokes.every(
        (stroke) =>
          !stroke.visible ||
          (node.strokeGeometry.length > 0 &&
            solidPaint(stroke) &&
            stroke.align === 'CENTER' &&
            !stroke.dashPattern?.length &&
            (stroke.cap ?? node.strokeCap) === 'NONE')
      )
    )
  }
  return (
    node.type === 'GROUP' &&
    !node.strokes.length &&
    !nodeHasVisibleFill(node) &&
    node.childIds.length > 0 &&
    graph.getChildren(node.id).every((child) => vectorTree(graph, child))
  )
}

function sharedVectorCrop(
  graph: SceneGraph,
  node: SceneNode,
  matrix: Mat3,
  scale: number,
  edge: number
) {
  // In output axes the crop has to end on the same float32 edge, not just
  // somewhere in the same pixel. A quarter turn exchanges its local axes.
  if (
    node.type !== 'FRAME' ||
    !node.clipsContent ||
    !plainLayer(node) ||
    node.isMask ||
    nodeHasRadius(node) ||
    node.flipX ||
    node.flipY ||
    Math.fround(node.rotation) % 90 !== 0 ||
    node.strokes.length ||
    nodeHasVisibleFill(node)
  )
    return false
  const bounds = transformedRectBounds(matrix, {
    x: 0,
    y: 0,
    width: node.width,
    height: node.height
  })
  if (
    Math.fround(bounds.maxY * scale) !== Math.fround(edge) ||
    bounds.minY * scale > Math.floor(edge)
  )
    return false
  const children = graph.getChildren(node.id)
  return children.length > 0 && children.every((child) => vectorTree(graph, child))
}

/** Sample only the part of the border cell inside the common clip. The ordinary
 * scene walk still applies every inner vector mask, in its own coordinate system. */
function drawVectorCrop(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  crop: VectorCrop,
  root: SceneNode,
  scale: number,
  start: number,
  edge: number
) {
  const saved = canvas.save(),
    viewport = r.worldViewport
  try {
    r.worldViewport = { x: 0, y: 0, w: root.width, h: root.height }
    canvas.translate(0, start)
    canvas.scale(1, 1 / (edge - start))
    canvas.translate(0, -start)
    canvas.scale(scale, scale)
    canvas.concat(crop.parent)
    r.renderNode(canvas, graph, crop.node.id, {}, 0, 0, crop.parent)
  } finally {
    r.worldViewport = viewport
    canvas.restoreToCount(saved)
  }
}

function flat(node: SceneNode): boolean {
  return (
    (node.type === 'FRAME' ||
      node.type === 'INSTANCE' ||
      node.type === 'COMPONENT' ||
      node.type === 'RECTANGLE') &&
    node.visible &&
    !node.isMask &&
    !node.internalOnly &&
    plainLayer(node) &&
    !node.rotation &&
    !node.flipX &&
    !node.flipY &&
    !nodeHasRadius(node) &&
    !node.strokes.length &&
    node.fills.every(solidPaint) &&
    node.fills.some((fill) => fill.visible && fill.opacity > 0)
  )
}

function unpaintedContainer(node: SceneNode) {
  return (
    (node.type === 'FRAME' || node.type === 'GROUP') &&
    !node.isMask &&
    !nodeHasVisibleFill(node) &&
    !node.effects.length &&
    !node.strokes.length &&
    !node.clipsContent
  )
}

/** A clipped stack of flat fills is a single shape in the areas where their edges coincide.
 * Exclude the full device footprints of any other artwork, including descendants. */
function sharedRuns(graph: SceneGraph, root: SceneNode, scale: number, right: boolean) {
  const [end, across, at, along] = right
    ? (['width', 'height', 'x', 'y'] as const)
    : (['height', 'width', 'y', 'x'] as const)
  const edge = root[end] * scale,
    length = root[across] * scale,
    start = Math.floor(edge)
  // Skia AA clips have quarter-sample coverage. Keep the analytic rectangle path where
  // the clip could lose a thin sliver or turn a partly covered sample fully opaque.
  if (!Number.isInteger(length) || !start || edge - start <= 1 / 8 || edge - start >= 7 / 8)
    return undefined
  const blocked: Run[] = []
  const paints: StackLayer[] = [{ fill: root, crops: [] }]
  function excludeChildren(node: SceneNode, matrix: Mat3, crops?: VectorCrop[]) {
    const masked = crops && graph.getChildren(node.id).some((child) => child.isMask)
    for (const id of paintOrder(node)) {
      const child = graph.getNode(id)
      if (child) exclude(child, matrix, masked ? undefined : crops)
    }
  }
  function exclude(node: SceneNode, parent: Mat3, crops?: VectorCrop[]) {
    if (!node.visible || node.internalOnly) return
    const matrix = Matrix.multiply(parent, getNodeLocalMatrix(node))
    // Unpainted containers don't draw a rectangle over their descendants.
    if (unpaintedContainer(node)) {
      const transparent = plainLayer(node) && !node.rotation && !node.flipX && !node.flipY
      return excludeChildren(node, matrix, transparent ? crops : undefined)
    }
    const bounds = subtreeRenderBounds(graph, node, matrix, { reach: 'drawn' })
    if (!bounds) return
    const max = (right ? bounds.maxX : bounds.maxY) * scale,
      min = (right ? bounds.minX : bounds.minY) * scale
    if (max <= start || min >= Math.ceil(edge)) return
    const run: Run = [
      Math.floor((right ? bounds.minY : bounds.minX) * scale),
      Math.ceil((right ? bounds.maxY : bounds.maxX) * scale)
    ]
    if (crops && !right && sharedVectorCrop(graph, node, matrix, scale, edge))
      crops.push({ run, node, parent })
    else blocked.push(run)
  }
  const sharesEdge = (node: SceneNode) =>
    flat(node) &&
    node[along] === 0 &&
    node[across] === root[across] &&
    node[at] + node[end] === root[end] &&
    node[at] * scale <= start
  for (const id of paintOrder(root)) {
    const node = graph.getNode(id)
    if (!node || !node.visible || node.internalOnly) continue
    if (node.isMask) return undefined
    if (sharesEdge(node)) {
      const crops: VectorCrop[] = []
      paints.push({ fill: node, crops })
      excludeChildren(node, getNodeLocalMatrix(node), crops)
    } else exclude(node, Matrix.identity())
  }
  if (paints.length === 1) return undefined
  const runs: Run[] = []
  let cursor = 0
  for (const [from, to] of blocked.sort(([a], [b]) => a - b)) {
    if (cursor >= length) break
    if (from > cursor) runs.push([cursor, Math.min(length, from)])
    cursor = Math.max(cursor, to)
  }
  if (cursor < length) runs.push([cursor, length])
  if (!runs.length) return undefined
  return { runs, paints, start, edge, right }
}

/** Draw the common coverage once, not once for each fill and again for the frame's clip.
 * The remaining scene has a disjoint clip. No changes to the graph, export bounds or pixels
 * after rasterization; the temporary layer is bounded by the intersected coverage cells. */
export function drawWithSharedClip(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  root: SceneNode,
  matrix: Mat3,
  draw: () => void
): void {
  if (!root.clipsContent || !flat(root)) return draw()
  const scale = matrix[0]
  if (
    scale <= 0 ||
    matrix[4] !== scale ||
    matrix[1] ||
    matrix[3] ||
    Math.fround(-root.x * scale) !== matrix[2] ||
    Math.fround(-root.y * scale) !== matrix[5]
  )
    return draw()
  const plan = sharedRuns(graph, root, scale, false) ?? sharedRuns(graph, root, scale, true)
  if (!plan) return draw()
  const { ck } = r,
    { start, edge, right } = plan
  const saved = canvas.save(),
    profile = r.documentColorSpace
  try {
    r.useDocumentColorSpace(graph.documentColorSpace)
    for (const [from, to] of plan.runs) {
      const area = right ? ck.LTRBRect(start, from, edge, to) : ck.LTRBRect(from, start, to, edge)
      const save = canvas.save()
      canvas.clipRect(area, ck.ClipOp.Intersect, true)
      // Keep fractional paint alpha through compositing. Only the clipped run needs F16.
      canvas.saveLayer(undefined, area, null, ck.SaveLayerF16ColorType)
      for (const { fill, crops } of plan.paints) {
        paintFills(r, fill.fills, fill, graph, () => canvas.drawPaint(r.fillPaint))
        for (const crop of crops)
          if (crop.run[1] > from && crop.run[0] < to)
            drawVectorCrop(r, canvas, graph, crop, root, scale, start, edge)
      }
      canvas.restoreToCount(save)
      const cell = right
        ? ck.LTRBRect(start, from, Math.ceil(edge), to)
        : ck.LTRBRect(from, start, to, Math.ceil(edge))
      canvas.clipRect(cell, ck.ClipOp.Difference, false)
    }
    draw()
  } finally {
    r.useDocumentColorSpace(profile)
    canvas.restoreToCount(saved)
  }
}
