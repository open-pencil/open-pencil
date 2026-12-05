import { computed, type ComputedRef } from 'vue'

import type { Editor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'

/**
 * The document's pages, which change only when what a page list shows of them does: their order,
 * their names, and whether each is empty, which makes a page named like a divider one. Edits inside
 * pages and selection changes leave the list as it was, so hundreds of pages are not rendered
 * again for each of them.
 */
export function usePageListPages(editor: Editor): ComputedRef<SceneNode[]> {
  const shown = computed(() => {
    void editor.state.sceneVersion
    return editor.graph
      .getPages()
      .map((page) => `${page.id}\u0000${page.name}\u0000${page.childIds.length === 0}`)
      .join('\u0001')
  })
  return computed(() => {
    void shown.value
    return editor.graph.getPages()
  })
}
