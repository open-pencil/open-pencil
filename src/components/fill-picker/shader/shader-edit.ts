import { onScopeDispose, watchEffect, type Ref } from 'vue'

import { shaderHandleAt, shaderHandleLayout, type ShaderEdit } from '@open-pencil/core'

import { useEditorStore } from '@/app/editor/active-store'

/** Which shader of the selected layer a picker edits: a paint's, or a Shader effect's. */
export type ShaderTarget = Pick<ShaderEdit, 'list' | 'index'>

/**
 * Shows the canvas handles of the shader component whose settings are open in a picker of
 * `target`, as gradient handles show while a gradient is edited: only for a single layer, and gone
 * when the settings close.
 */
export function useShaderEditing(
  target: () => ShaderTarget | null | undefined,
  component: Ref<number | null>
) {
  const store = useEditorStore()

  function edited(): ShaderEdit | null {
    const shader = target()
    const ids = [...store.state.selectedIds]
    const [nodeId] = ids
    if (!shader || component.value === null || ids.length !== 1 || !nodeId) return null
    return { nodeId, ...shader, component: component.value }
  }

  function show(edit: ShaderEdit | null) {
    const current = store.state.shaderEdit
    const same =
      current?.nodeId === edit?.nodeId &&
      current?.list === edit?.list &&
      current?.index === edit?.index &&
      current?.component === edit?.component
    if (same) return
    store.state.shaderEdit = edit
    store.requestRepaint()
  }

  watchEffect(() => show(edited()))
  onScopeDispose(() => show(null))
}

/** Whether a press lands on a shader handle, which must not close the picker. */
export function useShaderHandlePress() {
  const store = useEditorStore()
  return (event: PointerEvent): boolean => {
    const canvas = event.target
    if (!(canvas instanceof HTMLCanvasElement)) return false
    const layout = shaderHandleLayout(store.graph, store.state.shaderEdit, store.state)
    const bounds = canvas.getBoundingClientRect()
    return (
      shaderHandleAt(layout, { x: event.clientX - bounds.left, y: event.clientY - bounds.top }) !==
      null
    )
  }
}
