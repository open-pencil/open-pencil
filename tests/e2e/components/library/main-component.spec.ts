import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { saveToOriginFile } from '#tests/helpers/libraries/files'

function active(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) return null
    return {
      name: store.state.documentName,
      selected: [...store.state.selectedIds].map((id) => {
        const node = store.graph.getNode(id)
        return node && { name: node.name, type: node.type, copy: !!node.librarySource }
      })
    }
  })
}

test('go to main component opens the library’s own file at the component, from a new file too', async ({
  page
}) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.graph.createNode('COMPONENT', store.state.currentPageId, {
      name: 'Badge',
      componentKey: 'badge',
      width: 80,
      height: 32
    })
  })
  await saveToOriginFile(page, 'main-kit.fig')
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  await page.getByRole('button', { name: 'Publish library' }).click()
  const publish = page.getByRole('dialog').filter({ hasText: 'Publish library' })
  await publish.getByLabel('Library ID').fill('main-kit')
  await publish.getByLabel('Library name').fill('Main kit')
  await publish.getByRole('button', { name: 'Publish library' }).click()
  await expect(publish.getByLabel('Library ID')).toBeHidden()
  await page.keyboard.press('Escape')

  // A file created empty, never opened from disk.
  await page.keyboard.press('ControlOrMeta+KeyN')
  await expect.poll(async () => (await active(page))?.name).toBe('Untitled')
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  const manager = page.getByTestId('asset-libraries-dialog')
  const row = manager.getByText('Main kit', { exact: true }).locator('..').locator('..')
  await row.getByRole('button', { name: 'Enable library' }).click()
  await expect(row.getByRole('button', { name: 'Disable library' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'List view' }).click()
  await page
    .getByTestId('asset-item')
    .filter({ hasText: 'Badge' })
    .getByTestId('asset-insert')
    .click()
  await expect.poll(async () => (await active(page))?.selected[0]?.type).toBe('INSTANCE')

  await page.evaluate(() => window.openPencil?.getStore?.().goToMainComponent())
  await expect
    .poll(() => active(page))
    .toEqual({ name: 'main-kit', selected: [{ name: 'Badge', type: 'COMPONENT', copy: false }] })
})
