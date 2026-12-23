import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { CanvasGuideDriver } from '#tests/helpers/canvas/guides'
import { mockFontsource } from '#tests/helpers/fonts/fontsource'

async function setup(page: Page) {
  await mockFontsource(page, [])
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const driver = new CanvasGuideDriver(page)
  const twins = await driver.scenes.build('twins')
  const picker = page.getByRole('combobox', { name: /Layout guide/i })
  await expect(picker).toBeVisible()
  return { ...twins, picker, canvas, driver }
}

test('only guides that the editor can move are offered', async ({ page }) => {
  const { picker, driver, canvas } = await setup(page)
  await driver.scenes.build('mixedOwners')
  await picker.press('Space')
  await expect(page.getByRole('option', { name: /COMPONENT$/ })).toHaveCount(1)
  await expect(page.getByRole('option', { name: /INSTANCE|COMPONENT_SET/ })).toHaveCount(0)
  canvas.assertNoErrors()
})

test('Delete and Backspace on the closed picker leave the selected guide intact', async ({
  page
}) => {
  const { picker, first, driver, canvas } = await setup(page)
  await picker.press('Space')
  await page.keyboard.press('Home')
  await expect(page.getByRole('option', { name: /Card/ }).first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(picker).toBeFocused()
  expect((await driver.state()).selected?.ownerId).toBe(first)
  for (const key of ['Delete', 'Backspace']) {
    await page.keyboard.press(key)
    await expect(picker).toBeFocused()
    expect(await driver.positions(first)).toEqual([80])
  }
  canvas.assertNoErrors()
})

test('keyboard chooses just the copied guide and edits it in one undo step', async ({ page }) => {
  const { picker, first, second, other, driver, canvas } = await setup(page)
  for (let i = 0; i < 64 && !(await picker.evaluate((item) => item.matches(':focus'))); i++)
    await page.keyboard.press('Tab')
  await expect(picker).toBeFocused()
  await page.keyboard.press('Space')
  const cards = page.getByRole('option', { name: /Card/ })
  await expect(cards).toHaveCount(2)
  expect(new Set(await cards.allTextContents()).size).toBe(2)
  await expect(page.getByRole('option', { name: /Next/ })).toHaveCount(0)
  await page.keyboard.press('End')
  await expect(cards.last()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(picker).toBeFocused()
  expect((await driver.state()).selected?.ownerId).toBe(second)
  await page.keyboard.press('Tab')
  const field = page.getByRole('spinbutton', { name: /X Axis/ })
  await expect(field).toBeFocused()
  await page.keyboard.type('-13.25')
  await page.keyboard.press('Enter')
  expect(await driver.positions(first)).toEqual([80])
  expect(await driver.positions(second)).toEqual([-13.25])
  expect(await driver.positions(other)).toEqual([60])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => driver.positions(second)).toEqual([80])
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(() => driver.positions(second)).toEqual([-13.25])
  expect(await driver.positions(first)).toEqual([80])
  canvas.assertNoErrors()
})

test('cancel leaves the canvas unselected; each page offers only its own guides', async ({
  page
}) => {
  const { picker, first, second, other, driver, canvas } = await setup(page)
  await picker.focus()
  await page.keyboard.press('Space')
  const cards = page.getByRole('option', { name: /Card/ })
  await expect(cards).toHaveCount(2)
  await page.keyboard.press('End')
  await expect(cards.last()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(picker).toBeFocused()
  expect((await driver.state()).selected).toBeNull()
  await page.keyboard.press('PageDown')
  await expect.poll(() => driver.activePage()).toBe(other)
  await picker.focus()
  await page.keyboard.press('Space')
  const line = page.getByRole('option', { name: /Next/ })
  await expect(line).toHaveCount(1)
  await expect(cards).toHaveCount(0)
  await page.keyboard.press('End')
  await expect(line).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(picker).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('spinbutton', { name: /Y Axis/ })).toBeFocused()
  await page.keyboard.type('394')
  await page.keyboard.press('Enter')
  expect(await driver.positions(other)).toEqual([394])
  expect(await driver.positions(first)).toEqual([80])
  expect(await driver.positions(second)).toEqual([80])
  canvas.assertNoErrors()
})
