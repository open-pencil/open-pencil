import { onScopeDispose, watchEffect, type Ref } from 'vue'

import { activatePaintEdit, type BlurRampEdit } from '@open-pencil/core'
import type { Effect } from '@open-pencil/scene-graph'

import { useEditorStore } from '@/app/editor/active-store'

interface BlurRampTarget {
  edit: BlurRampEdit
  effect: Effect
}

/**
 * Shows the canvas handles of the progressive blur whose settings are open, as Figma desktop 126
 * does while its blur popover is open: only for a single layer, and gone when the settings close.
 */
export function useBlurRampEditing(expandedIndex: Ref<number | null>) {
  const store = useEditorStore()

  let observedTarget: BlurRampTarget | null = null

  function editedTarget(): BlurRampTarget | null {
    const index = expandedIndex.value
    const ids = [...store.state.selectedIds]
    const [nodeId] = ids
    if (index === null || ids.length !== 1 || !nodeId) return null
    // The layer's effects change through the graph, which the scene version tracks.
    void store.state.sceneVersion
    const effect = store.graph.getNode(nodeId)?.effects.at(index)
    return effect?.progressive ? { edit: { nodeId, index }, effect } : null
  }

  function show(edit: BlurRampEdit | null) {
    const current = store.state.blurRampEdit
    if (edit) {
      if (
        current?.nodeId === edit.nodeId &&
        current.index === edit.index &&
        !store.state.imageCropEdit
      )
        return
      activatePaintEdit(store.state, { kind: 'blur-ramp', edit })
    } else {
      if (!current) return
      store.state.blurRampEdit = null
    }
    store.requestRepaint()
  }

  watchEffect(() => {
    const target = editedTarget()
    if (!target) {
      observedTarget = null
      show(null)
      return
    }
    const unchanged =
      observedTarget?.edit.nodeId === target.edit.nodeId &&
      observedTarget.edit.index === target.edit.index &&
      observedTarget.effect === target.effect
    observedTarget = target
    if (!unchanged) show(target.edit)
  })
  onScopeDispose(() => show(null))
}
