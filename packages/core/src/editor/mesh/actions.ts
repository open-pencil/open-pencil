import { isEqual } from 'es-toolkit/predicate'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  createMeshPaint,
  meshOfPaint,
  withMeshPaints,
  type MeshGradient
} from '@open-pencil/scene-graph/mesh'

import { withStillPaintAt, type PaintList } from '#core/editor/paints/still'
import type { EditorContext } from '#core/editor/types'

interface NodeActions {
  updateNodeWithUndo(id: string, changes: Partial<SceneNode>, label?: string): void
}

/**
 * The changes that make paint `index` of `list` on `node` draw `mesh`: a mesh paint keeps its
 * image and takes the new mesh, any other paint becomes a new mesh paint. Null when the layer has
 * no such paint or the paint already draws `mesh`.
 */
export function meshPaintChanges(
  node: SceneNode,
  list: PaintList,
  index: number,
  mesh: MeshGradient
): Partial<SceneNode> | null {
  const previous = node[list].at(index)
  if (!previous) return null
  const existing = meshOfPaint(node, previous)
  if (isEqual(existing?.mesh, mesh)) return null
  const { paint, mesh: entry } = existing
    ? { paint: previous, mesh: { image: existing.image, mesh: structuredClone(mesh) } }
    : createMeshPaint(mesh)
  const { fills, strokes } = withStillPaintAt(node, list, index, paint)
  return {
    [list]: list === 'fills' ? fills : strokes,
    pluginData: withMeshPaints(node, [...fills, ...strokes], [entry])
  }
}

/**
 * Mesh gradient paint commands. A mesh paint is an image paint of the mesh's frame plus the mesh
 * in plugin data, so each command records both together, as one undo step.
 */
export function createMeshActions(ctx: EditorContext, nodes: NodeActions) {
  // A mesh's points stay on the canvas only while its layer is selected, however the selection
  // changed, as its picker belongs to that layer.
  ctx.onEditorEvent('selection:changed', (selectedIds) => {
    const edit = ctx.state.meshEdit
    if (edit && !selectedIds.includes(edit.nodeId)) {
      ctx.state.meshEdit = null
      ctx.requestRepaint()
    }
  })

  /**
   * Makes paint `index` of `list` on each of `nodeIds` draw `mesh`, as one undo step. Frames are
   * drawn once the edit settles.
   */
  function setMeshPaint(
    nodeIds: readonly string[],
    list: PaintList,
    index: number,
    mesh: MeshGradient
  ): void {
    ctx.undo.beginBatch('Set mesh gradient')
    try {
      for (const id of nodeIds) {
        const node = ctx.graph.getNode(id)
        const changes = node && meshPaintChanges(node, list, index, mesh)
        if (changes) nodes.updateNodeWithUndo(id, changes)
      }
    } finally {
      ctx.undo.commitBatch()
    }
  }

  return { setMeshPaint }
}
