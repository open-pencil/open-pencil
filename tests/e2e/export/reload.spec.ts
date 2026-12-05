import { readFile } from 'node:fs/promises'

import { strFromU8, unzipSync } from 'fflate'

import { expectDefined } from '@open-pencil/test-support/assert'

import { allowAppBoot, expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { exportReloadDriver } from '#tests/helpers/export/reload-driver'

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
