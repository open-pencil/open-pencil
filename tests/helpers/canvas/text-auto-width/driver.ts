import type { Page } from '@playwright/test'

import type * as TextAutoWidthScenes from '#tests/helpers/canvas/text-auto-width/scene'

export function textAutoWidthDriver(page: () => Page) {
  return {
    show() {
      return page().evaluate(async () => {
        const store = window.openPencil?.getStore?.()
        if (!store) {
          throw new Error('OpenPencil store not initialized')
        }
        const sceneURL = '/tests/helpers/canvas/text-auto-width/scene.ts'
        const scenes: typeof TextAutoWidthScenes = await window.__openPencilTestImport(sceneURL)
        scenes.createTextAutoWidthScene(store.graph, store.state.currentPageId)
        // Layers built on the graph skip the editor's text sizing; apply it as an edit would.
        for (const node of store.graph.getAllNodes()) {
          if (node.type === 'TEXT')
            store.updateNode(node.id, { textAutoResize: node.textAutoResize })
        }
        store.clearSelection()
        store.requestRender()
      })
    }
  }
}
