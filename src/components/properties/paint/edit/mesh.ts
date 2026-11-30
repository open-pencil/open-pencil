import { editedMeshLayout, type MeshEdit } from '@open-pencil/core'
import { hitTestMeshHandles } from '@open-pencil/core/geometry'

import { useEditorStore } from '@/app/editor/active-store'

type MeshTarget = Pick<MeshEdit, 'nodeId' | 'paint' | 'index'>

/**
 * Ties a paint's picker to the canvas mesh handles: while the picker of a single layer's paint is
 * open and the paint is a mesh, the canvas shows its points, and both share the selected point
 * and whether handles mirror.
 */
export function useMeshEditing() {
  const store = useEditorStore()

  function target(
    nodeIds: readonly string[],
    paint: MeshEdit['paint'],
    index: number
  ): MeshTarget | null {
    const [nodeId] = nodeIds
    return nodeIds.length === 1 && nodeId ? { nodeId, paint, index } : null
  }

  function editing(target: MeshTarget | null) {
    const edit = store.state.meshEdit
    if (!edit || !target) return null
    const same =
      edit.nodeId === target.nodeId && edit.paint === target.paint && edit.index === target.index
    return same ? edit : null
  }

  function setOpen(target: MeshTarget | null, open: boolean) {
    if (open && target) store.state.meshEdit = { ...target, point: null, mirror: true }
    else if (!open && editing(target)) store.state.meshEdit = null
    store.requestRepaint()
  }

  function point(target: MeshTarget | null): number | null {
    return editing(target)?.point ?? null
  }

  function setPoint(target: MeshTarget | null, point: number | null) {
    const edit = editing(target)
    if (!edit || edit.point === point) return
    store.state.meshEdit = { ...edit, point }
    store.requestRepaint()
  }

  function mirror(target: MeshTarget | null): boolean {
    return editing(target)?.mirror ?? true
  }

  function setMirror(target: MeshTarget | null, mirror: boolean) {
    const edit = editing(target)
    if (edit) store.state.meshEdit = { ...edit, mirror }
  }

  /** Whether a press lands on a mesh point or handle, which must not close the picker. */
  function pressesHandle(event: PointerEvent): boolean {
    const canvas = event.target
    if (!(canvas instanceof HTMLCanvasElement)) return false
    const layout = editedMeshLayout(store.graph, store.state.meshEdit, store.state)
    if (!layout) return false
    const bounds = canvas.getBoundingClientRect()
    return (
      hitTestMeshHandles(layout, {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top
      }) !== null
    )
  }

  return { target, setOpen, point, setPoint, mirror, setMirror, pressesHandle }
}
