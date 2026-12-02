import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { LAYER_HIT_PAD } from '#core/constants'
import type { EditorContext } from '#core/editor/types'
import { canvasRootId, resolveEditorProfile, stagedSlide } from '#core/editor/views'
import { motionAtPlayhead, type MotionView } from '#core/geometry/motion'
import { createSceneGeometry } from '#core/geometry/scene'

/** The layers a timeline moves under `frameId`, topmost first, as a click meets them. */
function drawingOrder(graph: SceneGraph, frameId: string, view: MotionView): string[] {
  const order: string[] = []
  const visit = (id: string) => {
    const node = graph.getNode(id)
    if (!node) return
    for (const child of node.childIds.toReversed()) visit(child)
    if (view.has(id)) order.push(id)
  }
  visit(frameId)
  return order
}

function insideBox(node: SceneNode, point: Vector, pad: number): boolean {
  return (
    point.x >= -pad &&
    point.y >= -pad &&
    point.x <= node.width + pad &&
    point.y <= node.height + pad
  )
}

const isWithin = (graph: SceneGraph, id: string, ancestorId: string) => {
  for (
    let node = graph.getNode(id);
    node;
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  )
    if (node.id === ancestorId) return true
  return false
}

/** Whether one layer holds the other, or they are the same. */
const relatedLayers = (graph: SceneGraph, a: string, b: string) =>
  isWithin(graph, a, b) || isWithin(graph, b, a)

/** Whether a layer, or one holding it, is moved by the timeline from where it rests. */
function movedAway(graph: SceneGraph, id: string, view: MotionView): boolean {
  for (
    let node = graph.getNode(id);
    node;
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  ) {
    const transform = view.get(node.id)?.transform
    if (
      transform &&
      (transform.x !== 0 ||
        transform.y !== 0 ||
        transform.rotation !== 0 ||
        transform.scaleX !== 1 ||
        transform.scaleY !== 1)
    )
      return true
  }
  return false
}

export function createSelectionHitTestActions(
  ctx: EditorContext,
  select: (ids: string[], additive?: boolean) => void,
  clearSelection: () => void,
  enterContainerOf: (nodeId: string) => void
) {
  /**
   * The layer a click selects, found from the page: the selection and the entered container open
   * their ancestors, so an entered container never limits where a click lands, as in Figma.
   */
  function hitTestAtPoint(cx: number, cy: number, deep = false): SceneNode | null {
    return hitAt(cx, cy, deep, false)
  }

  /** As `hitTestAtPoint`, with locked layers hit (`locked`), as a right-click hits them. */
  function hitAt(cx: number, cy: number, deep: boolean, locked: boolean): SceneNode | null {
    const playhead = ctx.state.motionPlayhead
    if (!playhead) return restingHitAt(cx, cy, deep, locked)
    const view = motionAtPlayhead(ctx.graph, { ...playhead, sceneVersion: ctx.state.sceneVersion })
    const pad = LAYER_HIT_PAD / ctx.state.zoom
    const drawn = createSceneGeometry(ctx.graph, null, view)
    // A layer the timeline moves is hit where it is drawn: the click is taken back to where the
    // layer rests, and the usual hit test decides what it selects there.
    for (const id of drawingOrder(ctx.graph, playhead.frameId, view)) {
      const node = ctx.graph.getNode(id)
      const local = node && drawn.toLocal(node, { x: cx, y: cy })
      if (!node || !local || !insideBox(drawn.node(node), local, pad)) continue
      const resting = Matrix.mapPoint(getWorldMatrix(node, ctx.graph), local)
      const hit = restingHitAt(resting.x, resting.y, deep, locked)
      if (hit && relatedLayers(ctx.graph, hit.id, id)) return hit
    }
    // Elsewhere, what rests under the click, unless the timeline has moved it away from there.
    const hit = restingHitAt(cx, cy, deep, locked)
    return hit && movedAway(ctx.graph, hit.id, view) ? null : hit
  }

  function restingHitAt(cx: number, cy: number, deep: boolean, locked: boolean): SceneNode | null {
    const renderer = ctx.getRenderer()
    if (!renderer) return null
    const pad = LAYER_HIT_PAD / ctx.state.zoom
    const scope = canvasRootId(ctx.graph, ctx.state)
    if (ctx.state.enteredContainerId && !ctx.graph.getNode(ctx.state.enteredContainerId)) {
      ctx.state.enteredContainerId = null
    }
    return deep
      ? ctx.graph.hitTestDeep(cx, cy, scope, pad)
      : ctx.graph.hitTestSelectable(cx, cy, scope, ctx.state.selectedIds, {
          pad,
          framesOpen: resolveEditorProfile(ctx.state).framesOpen,
          enteredId: ctx.state.enteredContainerId,
          locked
        })
  }

  /**
   * A name drawn on a pane's overlay canvas, in draw order: a component's label, then a section
   * title, then a frame title. A right-click hits a locked layer's name as it hits its body.
   */
  function labelAt(renderer: SkiaRenderer, cx: number, cy: number): SceneNode | null {
    // A slide on the stage hides every name around it, as the canvas draws none there.
    if (stagedSlide(ctx.graph, ctx.state)) return null
    const preview = ctx.state.rotationPreview
    const graph = ctx.graph
    const filter = { locked: true }
    if (typeof renderer.hitTestComponentLabel === 'function') {
      const component = renderer.hitTestComponentLabel(graph, cx, cy, preview, filter)
      if (component) return component
    }
    if (typeof renderer.hitTestSectionTitle === 'function') {
      const section = renderer.hitTestSectionTitle(graph, cx, cy, preview, filter)
      if (section) return section
    }
    return typeof renderer.hitTestFrameTitle === 'function'
      ? renderer.hitTestFrameTitle(graph, cx, cy, preview, filter)
      : null
  }

  /**
   * Selects what a right-click is over, as Figma does: the layer a click would select, a locked
   * one included, or else the frame or section whose empty area is under the point, which a click
   * leaves for a marquee. A name above a frame, section, or component is part of that layer, read
   * from `renderer` (the pane's overlay canvas; the editor's current canvas when omitted). The
   * entered container follows the selection, as it does after a press. Returns the layer it hit.
   * `keepSelectionOnMiss` leaves the selection alone when nothing is hit, as the Comment tool's
   * right-click does in Figma.
   */
  function selectAtPoint(
    cx: number,
    cy: number,
    renderer?: SkiaRenderer | null,
    { keepSelectionOnMiss = false }: { keepSelectionOnMiss?: boolean } = {}
  ): SceneNode | null {
    // Each pane hit-tests names with its own page, zoom, viewport, and label cache.
    const labels = renderer === undefined ? ctx.getRenderer() : renderer
    const hit =
      (labels ? labelAt(labels, cx, cy) : null) ??
      hitAt(cx, cy, false, true) ??
      ctx.graph.hitTestOpenContainer(cx, cy, canvasRootId(ctx.graph, ctx.state))
    if (hit) {
      if (!ctx.state.selectedIds.has(hit.id)) {
        select([hit.id])
        enterContainerOf(hit.id)
      }
    } else if (!keepSelectionOnMiss) {
      clearSelection()
    }
    return hit
  }

  return { hitTestAtPoint, selectAtPoint }
}
