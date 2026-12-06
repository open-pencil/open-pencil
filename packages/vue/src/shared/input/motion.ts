import { clamp } from 'es-toolkit'

import type { Editor } from '@open-pencil/core'
import { createSceneGeometry, type HeldMotion } from '@open-pencil/core/geometry'
import type { SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

/** Where a canvas point falls on a layer as the open Motion timeline draws it, and that box. */
function onDrawnLayer(editor: Editor, node: SceneNode, point: Vector) {
  // Drawn geometry carries ancestors' motion too, so a child of a moved frame converts as well.
  const motion = editor.motionView()
  if (!motion) return null
  const drawn = createSceneGeometry(editor.graph, editor.state.rotationPreview, motion)
  const local = drawn.toLocal(node, point)
  return local ? { local, box: drawn.node(node) } : null
}

/**
 * Where a resize held on a timeline must put the pointer, along one axis of the layer, for the
 * edge it took hold of to land under the pointer as drawn. The timeline draws the layer `delta`
 * larger than its own `size` and scales that by `scale` about its centre; `drawn` is where the
 * pointer falls across the drawn box. The edge opposite the grip stays where it is, so the far
 * edge moves twice as fast as the centre when the layer is scaled up.
 */
function heldAxis(drawn: number, size: number, delta: number, scale: number, grip: number) {
  const s = Math.abs(scale) || 1
  // Gripped by its far edge, the near edge stays; by its near edge, the far one does.
  if (grip > 0.5) return ((size + delta) * (1 - s) + 2 * drawn) / (1 + s) - delta
  if (grip < 0.5) return (2 * drawn) / (1 + s)
  // A handle in the middle of a side resizes the other axis only.
  const width = (size + delta) * s
  return width ? (drawn * size) / width : drawn
}

/** How much larger than its own a held layer's field was drawn when the hold began. */
function heldDelta(hold: HeldMotion, field: 'width' | 'height'): number {
  const was = hold.fields[field]
  const base = hold.base[field]
  return typeof was === 'number' && typeof base === 'number' ? was - base : 0
}

/**
 * Where a canvas point falls on `nodeId` as it rests, for a point over where the open Motion
 * timeline draws it: the same spot of the layer, before the timeline moved, turned and resized
 * it, so a handle drawn on its edge is the handle on its resting edge. While the layer is held
 * for a resize, the point is read so the edge taken lands under the pointer in the same move.
 * The point itself while no timeline is open.
 */
export function restingPoint(editor: Editor, nodeId: string, point: Vector): Vector {
  const node = editor.graph.getNode(nodeId)
  const on = node ? onDrawnLayer(editor, node, point) : null
  if (!node || !on) return point
  const { local, box } = on
  const hold = editor.state.motionPlayhead?.held?.[nodeId]
  const rest = hold
    ? {
        x: heldAxis(
          local.x,
          node.width,
          heldDelta(hold, 'width'),
          hold.transform.scaleX,
          hold.grip.x
        ),
        y: heldAxis(
          local.y,
          node.height,
          heldDelta(hold, 'height'),
          hold.transform.scaleY,
          hold.grip.y
        )
      }
    : // Edges map to edges: a layer the timeline draws wider is read across its own width.
      {
        x: box.width ? (local.x * node.width) / box.width : local.x,
        y: box.height ? (local.y * node.height) / box.height : local.y
      }
  return createSceneGeometry(editor.graph, editor.state.rotationPreview).toWorld(node, rest)
}

/** Where `point` takes hold of `nodeId` as it is drawn, as fractions of its drawn box. */
export function drawnGrip(editor: Editor, nodeId: string, point: Vector): Vector {
  const node = editor.graph.getNode(nodeId)
  const on = node ? onDrawnLayer(editor, node, point) : null
  if (!on) return { x: 0.5, y: 0.5 }
  const fraction = (at: number, size: number) => (size ? clamp(at / size, 0, 1) : 0.5)
  return { x: fraction(on.local.x, on.box.width), y: fraction(on.local.y, on.box.height) }
}
