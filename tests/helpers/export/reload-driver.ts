import type { Page } from '@playwright/test'

import type { SceneGraph } from '@open-pencil/scene-graph'

import { layerDriver } from '#tests/helpers/canvas/layers'
import { pageScene } from '#tests/helpers/canvas/page-scene'

import type * as ReloadScenes from './reload-scene'

export function exportReloadDriver(page: Page) {
  const scene = pageScene<typeof ReloadScenes>(() => page, '/tests/helpers/export/reload-scene.ts')
  const exportButton = page
    .getByRole('region', { name: 'Export', exact: true })
    .getByRole('button', { name: 'Export 2 layers', exact: true })

  return {
    exportButton,
    async prepareSelection() {
      const ids = await scene.build('exportArtwork')
      await layerDriver(() => page).select(ids)
      return ids
    },
    clickExportAndReload(ids: readonly string[]) {
      return exportButton.evaluate((button: HTMLButtonElement, selected) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Editor missing')
        Object.defineProperty(window, 'showSaveFilePicker', {
          configurable: true,
          value: undefined
        })
        const Graph = store.graph.constructor as typeof SceneGraph
        const reloaded = new Graph()
        const target = reloaded.getPages()[0]
        for (const id of selected) {
          const node = store.graph.getNode(id)
          if (!node) throw new Error('Export layer missing')
          reloaded.createNodeWithId(id, node.type, target.id, {
            name: 'Reloaded ' + node.name,
            x: node.x,
            y: node.y,
            width: node.width * 2,
            height: node.height,
            fills: node.fills
          })
        }
        // Commit the reload in the same task, while the first export is still awaiting.
        button.click()
        store.replaceGraph(reloaded)
      }, ids)
    }
  }
}
