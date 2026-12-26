import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, withHeldClock } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { minimapDriver } from '#tests/helpers/canvas/minimap/driver'
import { SCREEN } from '#tests/helpers/canvas/minimap/scene'
import { openAppMenu } from '#tests/helpers/menu'

// Test runs leave the minimap out of their captures unless asked for it.
test.beforeEach(async ({ page }) => {
  await page.goto('/?test&minimap')
  await new CanvasHelper(page).waitForInit()
})

test('the minimap shows the page and moves the canvas from it', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  const driver = minimapDriver(() => page)
  await driver.build()
  await expect(driver.minimap()).toBeVisible()

  // Pressing the last screen on the map centres the canvas on it.
  const box = expectDefined(await driver.minimap().boundingBox(), 'minimap bounds')
  await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2)
  const lastScreen = (SCREEN.count - 1) * (SCREEN.width + SCREEN.gap)
  await expect.poll(async () => (await driver.viewCenter()).x).toBeGreaterThan(lastScreen)

  // Dragging the viewport rectangle moves the canvas with it.
  const before = await driver.viewCenter()
  const rectangle = expectDefined(
    await driver.viewportRectangle().boundingBox(),
    'viewport rectangle bounds'
  )
  const start = { x: rectangle.x + rectangle.width / 2, y: rectangle.y + rectangle.height / 2 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x - 40, start.y, { steps: 4 })
  await page.mouse.up()
  const after = await driver.viewCenter()
  expect(after.x).toBeLessThan(before.x - SCREEN.width)
  expect(after.y).toBeCloseTo(before.y, 0)

  canvas.assertNoErrors()
})

test('the minimap pictures every screen of the page', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  const driver = minimapDriver(() => page)
  await driver.build()
  await expect(driver.minimap()).toBeVisible()
  await expect(driver.minimap().locator('canvas')).toHaveScreenshot('minimap-page.png')
  canvas.assertNoErrors()
})

test('the minimap follows edits that never pause', async ({ page }) => {
  await page.clock.install()
  await page.goto('/?test&minimap')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const driver = minimapDriver(() => page)
  await driver.build()
  await expect(driver.minimap()).toBeVisible()

  await withHeldClock(page, async () => {
    // Three seconds of edits, each well within the rest a picture otherwise waits for.
    let shown = false
    for (let edit = 0; edit < 30 && !shown; edit++) {
      await driver.paintLastScreenRed(edit)
      await page.clock.runFor(100)
      shown = await driver.showsRed()
    }
    expect(shown).toBe(true)
  })
  canvas.assertNoErrors()
})

test('the minimap shows a small frame whose layer reaches far out of it', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  const driver = minimapDriver(() => page)
  await driver.buildOverflowing()
  await expect(driver.minimap()).toBeVisible()
  canvas.assertNoErrors()
})

test('the minimap shows the view on a page whose layers draw nothing', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  const driver = minimapDriver(() => page)
  await driver.buildUndrawn()
  await expect(driver.viewportRectangle()).toBeVisible()
  canvas.assertNoErrors()
})

test('the minimap drops the picture of a document another one replaces', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  const driver = minimapDriver(() => page)
  await driver.build()
  await expect(driver.minimap()).toBeVisible()
  expect(await driver.replaceDocument()).toBe(false)
  await expect(driver.minimap()).toBeVisible()
  canvas.assertNoErrors()
})

test('the minimap hides from its own menu and comes back from View', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  const driver = minimapDriver(() => page)
  await driver.build()

  await driver.minimap().click({ button: 'right' })
  const hide = page.getByRole('menuitem', { name: 'Hide minimap' })
  await expect(hide).toBeVisible()
  // The canvas's own menu stays closed: the minimap answers its right-click.
  await expect(page.getByTestId('context-paste')).toHaveCount(0)
  await hide.click()
  await expect(driver.minimap()).toHaveCount(0)

  const toggle = (await openAppMenu(page, 'View')).getByRole('menuitemcheckbox', {
    name: 'Minimap'
  })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(driver.minimap()).toBeVisible()

  canvas.assertNoErrors()
})

test('a deck has no minimap: it moves slide by slide from its filmstrip', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  const driver = minimapDriver(() => page)
  await driver.build()
  await expect(driver.minimap()).toBeVisible()

  await driver.makeDeck()
  await expect(driver.minimap()).toHaveCount(0)

  // Nor does it offer one to turn on, in the View menu or the zoom menu.
  const view = await openAppMenu(page, 'View')
  await expect(view.getByRole('menuitemcheckbox', { name: 'Rulers' })).toBeVisible()
  await expect(view.getByRole('menuitemcheckbox', { name: 'Minimap' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByTestId('zoom-dropdown-trigger').click()
  await expect(page.getByRole('menuitem', { name: /Zoom to fit/ })).toBeVisible()
  await expect(page.getByTestId('zoom-menu-minimap')).toHaveCount(0)

  canvas.assertNoErrors()
})
