import { reactive } from 'vue'

import { activatePaintEdit, editedMesh, editedMeshLayout, type MeshEdit } from '@open-pencil/core'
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
  /**
   * The selected point and mirroring while the picker edits several layers' meshes, which the
   * canvas does not show: the picker keeps them itself.
   */
  const detached = reactive({ point: 0, mirror: true })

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
    if (open && target) {
      activate(target)
    } else if (!open && editing(target)) store.state.meshEdit = null
    store.requestRepaint()
  }

  function activate(target: MeshTarget | null) {
    if (!target || editing(target)) return
    const edit = { ...target, point: 0, mirror: true }
    if (editedMesh(store.graph, edit)) activatePaintEdit(store.state, { kind: 'mesh', edit })
  }

  function point(target: MeshTarget | null): number | null {
    return target ? (editing(target)?.point ?? null) : detached.point
  }

  function setPoint(target: MeshTarget | null, point: number | null) {
    if (!target) {
      detached.point = point ?? 0
      return
    }
    const edit = editing(target)
    if (!edit || edit.point === point) return
    store.state.meshEdit = { ...edit, point }
    store.requestRepaint()
  }

  function mirror(target: MeshTarget | null): boolean {
    return target ? (editing(target)?.mirror ?? true) : detached.mirror
  }

  function setMirror(target: MeshTarget | null, mirror: boolean) {
    if (!target) {
      detached.mirror = mirror
      return
    }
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

  return { target, activate, setOpen, point, setPoint, mirror, setMirror, pressesHandle }
}
