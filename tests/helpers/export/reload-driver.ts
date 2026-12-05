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

export function holdCopyImageRender(page: Page, id: string) {
  return page.evaluateHandle((id) => {
    const store = window.openPencil?.getStore?.()
    const renderer = store?.renderer
    const original = store?.graph.getNode(id)
    if (!store || !renderer || !original?.parentId) throw new Error('Copy layer missing')

    const Graph = store.graph.constructor as typeof SceneGraph
    const reloaded = new Graph()
    const [empty] = reloaded.getPages()
    reloaded.createNodeWithId(original.parentId, 'CANVAS', reloaded.rootId)
    reloaded.deleteNode(empty.id)
    reloaded.createNodeWithId(id, original.type, original.parentId, {
      name: original.name,
      x: original.x,
      y: original.y,
      width: original.width * 2,
      height: original.height,
      fills: original.fills
    })

    const fontWait = Promise.withResolvers<undefined>()
    const renderStarted = Promise.withResolvers<undefined>()
    const copy = Promise.withResolvers<{ width: number; height: number }>()
    const originalFontWait = renderer.whenFontsLoaded
    renderer.whenFontsLoaded = () => {
      renderStarted.resolve(undefined)
      return fontWait.promise
    }
    const originalWrite = navigator.clipboard.write
    navigator.clipboard.write = async ([item]) => {
      try {
        const bitmap = await createImageBitmap(await item.getType('image/png'))
        copy.resolve({ width: bitmap.width, height: bitmap.height })
        bitmap.close()
      } catch (error) {
        copy.reject(error)
      }
    }
    return {
      started: renderStarted.promise,
      image: copy.promise,
      reload() {
        store.replaceGraph(reloaded)
        fontWait.resolve(undefined)
      },
      dispose() {
        renderer.whenFontsLoaded = originalFontWait
        navigator.clipboard.write = originalWrite
        fontWait.resolve(undefined)
      }
    }
  }, id)
}
