import { readFile } from 'node:fs/promises'

import { strFromU8, unzipSync } from 'fflate'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { allowAppBoot, expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

test('a ZIP export keeps the layers from before a document reload', async ({ page }) => {
  allowAppBoot()
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const ids = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor missing')
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined })
    const ids = [
      ['Cover', 40],
      ['Back', 60]
    ].map(([name, width], index) => {
      const id = store.createShape('RECTANGLE', 100 + index * 100, 100, Number(width), 40)
      store.updateNode(id, { name: String(name), exportSettings: [{ scale: 1, format: 'svg' }] })
      return id
    })
    store.select(ids)
    store.requestRender()
    return ids
  })

  const button = page.getByTestId('export-button')
  await expect(button).toBeEnabled()
  const downloading = page.waitForEvent('download')
  await button.evaluate((element: HTMLButtonElement, selected) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor missing')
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
    // Start the real panel action, then commit a reload while its first export is awaiting.
    element.click()
    store.replaceGraph(reloaded)
  }, ids)

  const download = await downloading
  expect(download.suggestedFilename()).toBe('export.zip')
  const contents = unzipSync(await readFile(expectDefined(await download.path())))
  expect(Object.keys(contents)).toEqual(['Cover.svg', 'Back.svg'])
  expect(strFromU8(contents['Cover.svg'])).toContain('width="40"')
  expect(strFromU8(contents['Back.svg'])).toContain('width="60"')
})
