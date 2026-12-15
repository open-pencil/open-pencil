import { editedMesh, editedMeshLayout, meshPaintChanges, type Editor } from '@open-pencil/core'
import { createSceneGeometry, hitTestMeshHandles } from '@open-pencil/core/geometry'
import { withMeshHandle, withMeshPointAt } from '@open-pencil/scene-graph/mesh'

import type { DragMesh, DragState } from '#vue/shared/input/types'

/**
 * Starts dragging a point or handle of the mesh gradient whose picker is open, if one is under
 * the pointer. Pressing a point selects it, which shows its handles and gives the picker its
 * colour. A point on the layer's edge slides along it, and a handle with mirroring on turns the
 * one across the point with it. Each drag is one undo step.
 */
export function tryStartMeshDrag(
  editor: Editor,
  sx: number,
  sy: number,
  setDrag: (drag: DragState) => void
): boolean {
  const edit = editor.state.meshEdit
  const edited = editedMesh(editor.graph, edit)
  const layout = editedMeshLayout(editor.graph, edit, editor.state)
  if (!edit || !edited || !layout) return false
  const found = hitTestMeshHandles(layout, { x: sx, y: sy })
  if (!found) return false
  // A narrowed copy the drag's closures keep.
  const hit = found

  const { node } = edited
  const original = structuredClone(edited.mesh.mesh)
  const { paint: list, index: paintIndex, mirror } = edit
  if (hit.kind === 'point' && edit.point !== hit.index) {
    editor.state.meshEdit = { ...edit, point: hit.index }
    editor.requestRepaint()
  }
  const preview = editor.beginNodePreview('Edit mesh gradient')

  function update(screenX: number, screenY: number) {
    const current = editor.graph.getNode(node.id)
    if (!current || !(current.width > 0 && current.height > 0)) return
    const local = createSceneGeometry(editor.graph).screenToLocal(
      current,
      { x: screenX, y: screenY },
      editor.state
    )
    if (!local) return
    const unit = { x: local.x / current.width, y: local.y / current.height }
    const at = original.points[hit.index].position
    const mesh =
      hit.kind === 'point'
        ? withMeshPointAt(original, hit.index, unit)
        : withMeshHandle(
            original,
            hit.index,
            hit.side,
            { x: unit.x - at.x, y: unit.y - at.y },
            mirror
          )
    const changes = meshPaintChanges(current, list, paintIndex, mesh)
    if (changes) preview.update(node.id, changes)
  }

  const drag: DragMesh = {
    type: 'mesh',
    update,
    commit: () => preview.commit(),
    cancel: () => preview.cancel()
  }
  setDrag(drag)
  return true
}
