import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { meshOfPaint } from '@open-pencil/scene-graph/mesh'

import type { MeshEdit } from '#core/editor/types'
import {
  createSceneGeometry,
  meshHandleLayout,
  type MeshHandleLayout,
  type RotationPreview,
  type ViewportTransform
} from '#core/geometry'

/** The mesh paint being edited and the layer it belongs to, if it still draws a mesh. */
export function editedMesh(graph: SceneGraph, edit: MeshEdit | null | undefined) {
  if (!edit) return null
  const node = graph.getNode(edit.nodeId)
  const paint = node?.[edit.paint][edit.index]
  const mesh = node && paint ? meshOfPaint(node, paint) : null
  if (!node || !paint || !mesh) return null
  return { node, paint, mesh }
}

/** Where the edited mesh's points and the selected point's handles sit on screen. */
export function editedMeshLayout(
  graph: SceneGraph,
  edit: MeshEdit | null | undefined,
  viewport: ViewportTransform,
  preview?: RotationPreview | null
): MeshHandleLayout | null {
  const edited = editedMesh(graph, edit)
  if (!edited || !edit) return null
  const geometry = createSceneGeometry(graph, preview)
  const node: SceneNode = edited.node
  return meshHandleLayout(edited.mesh.mesh, node.width, node.height, edit.point, (local) =>
    geometry.toScreen(node, local, viewport)
  )
}
