import { computed } from 'vue'

import { readCodeComponent } from '@open-pencil/scene-graph/code-components'
import { inspectedFrame } from '@open-pencil/scene-graph/generated'

import type { EditorStore } from '@/app/editor/session'

/** The code component the selection is, or is layers of what it rendered. */
export function useSelectedCodeComponent(store: EditorStore) {
  const id = computed(() => {
    const owners = store.getSelectedNodes().map((node) => {
      if (node.type === 'COMPONENT_RENDER') return node.id
      return inspectedFrame(store.graph, node)?.id ?? null
    })
    const [first] = owners
    return first && owners.every((owner) => owner === first) ? first : null
  })
  /**
   * The name of the file the document holds for it. A project's component has none here: its
   * project holds it.
   */
  const file = computed(() => {
    void store.state.sceneVersion
    const node = id.value ? store.graph.getNode(id.value) : undefined
    const component = node && readCodeComponent(node)
    return component && component.module === undefined ? component.filename : null
  })
  return { id, file }
}
