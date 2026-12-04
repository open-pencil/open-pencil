import type { Page } from '@playwright/test'

import type * as TextAutoWidthScenes from '#tests/helpers/canvas/text-auto-width/scene'
import { pageModule } from '#tests/helpers/runner/browser/handle'

export function textAutoWidthDriver(page: () => Page) {
  return {
    async show() {
      const sceneModule = await pageModule<typeof TextAutoWidthScenes>(
        page(),
        '/tests/helpers/canvas/text-auto-width/scene.ts'
      )
      return sceneModule.evaluate(async (scenes) => {
        const store = window.openPencil?.getStore?.()
        if (!store) {
          throw new Error('OpenPencil store not initialized')
        }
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
