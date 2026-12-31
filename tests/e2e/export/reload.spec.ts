import { readFile } from 'node:fs/promises'

import { strFromU8, unzipSync } from 'fflate'

import { expectDefined } from '@open-pencil/test-support/assert'

import { allowAppBoot, expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { layerDriver } from '#tests/helpers/canvas/layers'
import { exportReloadDriver, holdCopyImageRender } from '#tests/helpers/export/reload-driver'

test('a ZIP export keeps the layers from before a document reload', async ({ page }) => {
  allowAppBoot()
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const driver = exportReloadDriver(page)
  const ids = await driver.prepareSelection()
  await expect(driver.exportButton).toBeEnabled()
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    driver.clickExportAndReload(ids)
  ])
  expect(download.suggestedFilename()).toBe('export.zip')
  const contents = unzipSync(await readFile(expectDefined(await download.path())))
  expect(Object.keys(contents)).toEqual(['Cover.svg', 'Back.svg'])
  expect(strFromU8(contents['Cover.svg'])).toContain('width="40"')
  expect(strFromU8(contents['Back.svg'])).toContain('width="60"')
})

test('Copy as PNG keeps the original layer when a reload happens while it waits for fonts', async ({
  page
}) => {
  allowAppBoot()
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const driver = exportReloadDriver(page)
  const [id] = await driver.prepareSelection()
  await layerDriver(() => page).select([id])
  await canvas.waitForRender()
  const layer = page.getByTestId('layers-item').filter({ hasText: 'Cover' })
  await layer.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Copy/Paste as', exact: true }).click()
  const copy = page.getByRole('menuitem', { name: /^Copy as PNG/ })
  await expect(copy).toBeEnabled()

  const render = await holdCopyImageRender(page, id)
  try {
    await copy.click()
    await render.evaluate((held) => held.started)
    await render.evaluate((held) => held.reload())
    expect(await render.evaluate((held) => held.image)).toEqual({ width: 80, height: 80 })
  } finally {
    await render.evaluate((held) => held.dispose())
    await render.dispose()
  }
})
