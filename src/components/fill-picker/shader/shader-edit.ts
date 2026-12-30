import { onScopeDispose, watch, type Ref } from 'vue'

import {
  activatePaintEdit,
  shaderHandleAt,
  shaderHandleLayout,
  type ShaderEdit
} from '@open-pencil/core'

import { useEditorStore } from '@/app/editor/active-store'

/** Which shader of the selected layer a picker edits: a paint's, or a Shader effect's. */
export type ShaderTarget = Pick<ShaderEdit, 'list' | 'index'>

/** Whether two edits name the same component of the same shader. */
function sameEdit(a: ShaderEdit | null | undefined, b: ShaderEdit | null | undefined): boolean {
  return (
    a?.nodeId === b?.nodeId &&
    a?.list === b?.list &&
    a?.index === b?.index &&
    a?.component === b?.component
  )
}

/**
 * Shows the canvas handles of the shader component whose settings are open in a picker of
 * `target`, as gradient handles show while a gradient is edited: only for a single layer, and gone
 * when the settings close. A fill picker and an effect row can both be open: each clears only the
 * handles it showed, so closing one leaves the other's.
 */
export function useShaderEditing(
  target: () => ShaderTarget | null | undefined,
  component: Readonly<Ref<number | null>>
) {
  const store = useEditorStore()
  let shown: ShaderEdit | null = null

  function edited(): ShaderEdit | null {
    const shader = target()
    const ids = [...store.state.selectedIds]
    const [nodeId] = ids
    if (!shader || component.value === null || ids.length !== 1 || !nodeId) return null
    return { nodeId, ...shader, component: component.value }
  }

  function show(edit: ShaderEdit | null) {
    const current = store.state.shaderEdit
    const next = edit ?? (shown && sameEdit(current, shown) ? null : current)
    shown = edit
    if (next) {
      if (sameEdit(current, next) && !store.state.imageCropEdit) return
      activatePaintEdit(store.state, { kind: 'shader', edit: next })
    } else {
      if (sameEdit(current, next)) return
      store.state.shaderEdit = null
    }
    store.requestRepaint()
  }

  // Watched rather than an effect, so another picker showing its handles does not run this again.
  watch(edited, show, { immediate: true })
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
