import { clamp } from 'es-toolkit'

import type { Editor } from '@open-pencil/core'
import { createSceneGeometry } from '@open-pencil/core/geometry'
import type { SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

/** Where a canvas point falls on a layer as the open Motion timeline draws it, and that box. */
function onDrawnLayer(editor: Editor, node: SceneNode, point: Vector) {
  const motion = editor.motionView()
  if (!motion?.has(node.id)) return null
  const drawn = createSceneGeometry(editor.graph, editor.state.rotationPreview, motion)
  const local = drawn.toLocal(node, point)
  return local ? { local, box: drawn.node(node) } : null
}

/**
 * Where a canvas point falls on `nodeId` as it rests, for a point over where the open Motion
 * timeline draws it: the same spot of the layer, before the timeline moved, turned and resized
 * it, so a handle drawn on its edge is the handle on its resting edge. While the layer is held
 * for a resize, the point is read by where the resize took hold, so the edge taken follows the
 * pointer exactly. The point itself while no timeline moves the layer.
 */
export function restingPoint(editor: Editor, nodeId: string, point: Vector): Vector {
  const node = editor.graph.getNode(nodeId)
  const on = node ? onDrawnLayer(editor, node, point) : null
  if (!node || !on) return point
  const { local, box } = on
  const hold = editor.state.motionPlayhead?.held?.[nodeId]
  const rest = hold
    ? // Held, the drawn box is the resting one grown by a fixed amount, which the grip takes off.
      {
        x: local.x - (box.width - node.width) * hold.grip.x,
        y: local.y - (box.height - node.height) * hold.grip.y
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
