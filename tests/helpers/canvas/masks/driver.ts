import type { Page } from '@playwright/test'

import type * as MaskScenes from '#tests/helpers/canvas/masks/scene'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { pageModule } from '#tests/helpers/runner/browser/handle'

/**
 * Builds a mask scene on the open page and leaves it unselected for a canvas snapshot. Its
 * builders store images through the page's own store, which `pageScene` cannot hand them from
 * the test, so it builds in the page itself and then waits for the scene to settle as `pageScene`
 * does.
 */
export function maskSceneDriver(page: () => Page) {
  return {
    async show(name: MaskScenes.MaskSceneName) {
      const sceneModule = await pageModule<typeof MaskScenes>(
        page(),
        '/tests/helpers/canvas/masks/scene.ts'
      )
      await sceneModule.evaluate(async (scenes, name) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        await scenes.MASK_SCENES[name](store.graph, store.state.currentPageId, (bytes) =>
          store.storeImage(bytes)
        )
        store.clearSelection()
        store.requestRender()
      }, name)
      await waitForSettledScene(page())
    }
  }
}
