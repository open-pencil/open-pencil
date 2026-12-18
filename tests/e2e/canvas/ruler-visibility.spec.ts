import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

for (const suppressed of [false, true]) {
  test(`ruler menu changes rendered visibility with no-rulers=${suppressed}`, async ({ page }) => {
    await page.goto(suppressed ? '/?test&no-rulers' : '/?test')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    await page.mouse.move(0, 0)
    const initial = await canvas.screenshotCanvasRegion()

    async function toggleRulers() {
      await page.getByRole('button', { name: '100%', exact: true }).click()
      await page.getByRole('menuitem', { name: /^Rulers\b/ }).click()
      await page.keyboard.press('Escape')
      await page.mouse.move(0, 0)
      await canvas.waitForRender()
    }

    await toggleRulers()
    const hidden = await canvas.screenshotCanvasRegion()
    expect(hidden.equals(initial)).toBe(suppressed)
    await toggleRulers()
    expect((await canvas.screenshotCanvasRegion()).equals(initial)).toBe(true)
    canvas.assertNoErrors()
  })
}

test('guide visibility persists without changing the document or hiding the rulers', async ({
  page
}) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.mouse.move(0, 0)
  const before = await canvas.screenshotCanvasRegion()
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor not ready')
    store.addGuide(store.state.currentPageId, 'x', 160)
  })
  await canvas.waitForRender()
  const visible = await canvas.screenshotCanvasRegion()
  expect(visible.equals(before)).toBe(false)
  await page.keyboard.press('Shift+g')
  await canvas.waitForRender()
  expect((await canvas.screenshotCanvasRegion()).equals(before)).toBe(true)
  expect(
    await page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      return store?.graph.getNode(store.state.currentPageId)?.guides.length
    })
  ).toBe(1)
  await page.reload()
  await canvas.waitForInit()
  expect(await page.evaluate(() => window.openPencil?.getStore?.().state.showGuides)).toBe(false)
  await page.getByRole('button', { name: '100%', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Guides\b/ }).click()
  await page.keyboard.press('Escape')
  await canvas.waitForRender()
  expect(await page.evaluate(() => window.openPencil?.getStore?.().state.showGuides)).toBe(true)
  canvas.assertNoErrors()
})
