import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { saveToOriginFile } from '#tests/helpers/libraries/files'

/** Names the page's first layer, adding it when there is none. */
async function nameLayer(page: Page, name: string) {
  await page.evaluate((layerName) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const [layer] = store.graph.getChildren(store.state.currentPageId)
    const id = layer?.id ?? store.createShape('RECTANGLE', 40, 40, 120, 80)
    store.updateNodeWithUndo(id, { name: layerName }, 'Rename')
  }, name)
}

function layerNames(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    return store?.graph.getChildren(store.state.currentPageId).map((node) => node.name)
  })
}

/** Writes one file's bytes over another's, as a program apart from the editor does. */
async function copyOriginFile(page: Page, from: string, to: string) {
  await page.evaluate(
    async ([source, target]) => {
      const root = await navigator.storage.getDirectory()
      const bytes = await (await (await root.getFileHandle(source)).getFile()).arrayBuffer()
      const writable = await (await root.getFileHandle(target)).createWritable()
      await writable.write(bytes)
      await writable.close()
    },
    [from, to] as const
  )
}

function sameOriginFiles(page: Page, first: string, second: string) {
  return page.evaluate(
    async (names) => {
      const root = await navigator.storage.getDirectory()
      const [a, b] = await Promise.all(
        names.map(async (name) => (await (await root.getFileHandle(name)).getFile()).text())
      )
      return a === b
    },
    [first, second]
  )
}

test('saving over a file another program changed asks which version to keep', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  await nameLayer(page, 'Theirs')
  await saveToOriginFile(page, 'theirs.fig')
  await nameLayer(page, 'Opened')
  await saveToOriginFile(page, 'design.fig')
  const dialog = page.getByRole('alertdialog')

  await nameLayer(page, 'Mine')
  await copyOriginFile(page, 'theirs.fig', 'design.fig')
  await page.keyboard.press('ControlOrMeta+KeyS')
  await expect(dialog).toContainText('“design” changed on disk. Replace it?')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  expect(await sameOriginFiles(page, 'theirs.fig', 'design.fig')).toBe(true)
  expect(await layerNames(page)).toEqual(['Mine'])

  await page.keyboard.press('ControlOrMeta+KeyS')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect.poll(() => layerNames(page)).toEqual(['Theirs'])

  await nameLayer(page, 'Mine again')
  await copyOriginFile(page, 'theirs.fig', 'design.fig')
  await page.keyboard.press('ControlOrMeta+KeyS')
  await dialog.getByRole('button', { name: 'Replace' }).click()
  await expect.poll(() => sameOriginFiles(page, 'theirs.fig', 'design.fig')).toBe(false)

  // The file is the document's own again, so the next save asks nothing.
  await nameLayer(page, 'Saved')
  await page.keyboard.press('ControlOrMeta+KeyS')
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().hasUnsavedChanges()))
    .toBe(false)
  await expect(dialog).toBeHidden()
  canvas.assertNoErrors()
})
