import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { CanvasGuideDriver } from '#tests/helpers/canvas/guides'
import { mockFontsource } from '#tests/helpers/fonts/fontsource'

async function addLine(page: Page) {
  await mockFontsource(page, [])
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  const driver = new CanvasGuideDriver(page)
  await canvas.waitForInit()
  await canvas.setView({ panX: 0, panY: 0, zoom: 1 })
  await driver.addFromRuler('y', 240, 150)
  const before = await driver.state()
  expect(before.selected).not.toBeNull()
  expect(before.guides?.map((guide) => guide.position)).toEqual([150])
  return { before, canvas, driver }
}

for (const key of ['Backspace', 'Delete']) {
  test(`the View menu holds ${key} back from a selected guide`, async ({ page }) => {
    const { before, canvas, driver } = await addLine(page)
    await page.getByRole('menuitem', { name: 'View', exact: true }).click()
    await expect(page.getByRole('menuitemcheckbox', { name: /Layout guides/i })).toBeVisible()
    expect(await driver.state()).toEqual(before)
    await page.keyboard.press(key)
    expect(await driver.state()).toEqual(before)
    await page.keyboard.press('Escape')
    expect(await driver.state()).toEqual(before)
    canvas.assertNoErrors()
  })

  test(`the canvas still takes ${key} and undo restores the guide`, async ({ page }) => {
    const { before, canvas, driver } = await addLine(page)
    await page.keyboard.press(key)
    expect(await driver.state()).toEqual({ selected: null, guides: [] })
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(async () => (await driver.state()).guides).toEqual(before.guides)
    canvas.assertNoErrors()
  })
}
