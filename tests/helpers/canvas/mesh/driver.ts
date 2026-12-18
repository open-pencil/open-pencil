import type { Page } from '@playwright/test'

import type * as MeshScene from '#tests/helpers/canvas/mesh/scene'
import { pageScene, showView } from '#tests/helpers/canvas/page-scene'

/** Builds a mesh gradient scene and shows its handles as its open fill picker does. */
export function meshDriver(page: () => Page) {
  const scenes = pageScene<typeof MeshScene>(page, '/tests/helpers/canvas/mesh/scene.ts')
  return {
    /** The mesh rectangle, selected, at 200% with its top-left 100 px into the canvas. */
    async show() {
      await showView(page(), { zoom: 2, panX: 100, panY: 100 })
      const { nodeId } = await scenes.build('createMeshScene')
      await page().evaluate((id) => window.openPencil?.getStore?.().select([id]), nodeId)
      return nodeId
    },

    /** Shows the mesh's points and the centre point's handles, without the picker. */
    edit(nodeId: string) {
      return page().evaluate((nodeId) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        store.state.meshEdit = { nodeId, paint: 'fills', index: 0, point: 4, mirror: true }
        store.requestRender()
      }, nodeId)
    }
  }
}
